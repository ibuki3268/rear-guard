// 重いときだけ、見た目を少しずつ落として速さを保つ（自動の品質調整）。
// 毎フレームの間隔（dt）を2秒ずつ平均して、遅ければ config.degradeOrder の順に1段ずつ落とす。
// - 速い PC では何も落とさない
// - 落としても速くならなかった段（30fps に抑えられた画面、CPU が原因のときの解像度など）は、
//   すぐ元に戻して二度と使わない。効かないのに見た目だけ落ちるのを避ける
// - 速さが戻ったら、最後に落とした段から1段ずつ戻す。戻してすぐ遅くなった段は、もう戻さない
//   （行ったり来たりで画面がちらつかないように）
//
// 時刻は描画ループの dt（外から渡される時計から作ったもの）だけを使う。
import type { DegradeStep } from '../config'

export interface QualityGovernor {
  /** 毎フレーム呼ぶ。dt は前フレームからの秒 */
  update(dt: number): void
  /** 今、何段落としているか（0 = 落としていない） */
  readonly level: number
}

export interface QualityOptions {
  /** 落とす順番。先頭から落とす（config.degradeOrder） */
  order: readonly DegradeStep[]
  /** 落とす前の解像度の倍率（devicePixelRatio を上限で切った値） */
  basePixelRatio: number
  setPixelRatio(ratio: number): void
  setParticlesEnabled(enabled: boolean): void
}

// ---- しきい値（時間はすべて秒） ------------------------------------------------------

/** 1回の判断に使う長さ */
const CHUNK_SEC = 2
/** 2秒の平均の間隔がこれより長い（約 45fps 未満）なら1段落とす */
const SLOW_SEC = 1 / 45
/** 平均の間隔がこれより短い（約 57fps 以上）2秒が続いたら1段戻す */
const FAST_SEC = 1 / 57
/** 戻すのは慎重に。速い2秒がこの回数続いたら戻す（= 8秒） */
const FAST_CHUNKS = 4
/** 落としたあと、平均の間隔がこの割合より縮まなければ「効かなかった」とみなす */
const MIN_GAIN = 0.92
/** 段を変えた直後は、落ち着くまで判断しない */
const SETTLE_SEC = 1.5
/** 起動直後（読み込み・シェーダーの準備で遅い）は判断しない */
const WARMUP_SEC = 3
/** 解像度を落とすときの倍率。1段ずつ進む */
const RESOLUTION_STEPS = [0.8, 0.65] as const

type Action = { kind: 'particles' } | { kind: 'resolution'; scale: number }

interface Step {
  readonly action: Action
  /** 今、落としているか */
  on: boolean
  /** 効かなかったので、もう使わない */
  useless: boolean
  /** 戻してすぐ遅くなったので、もう戻さない */
  locked: boolean
}

export function createQualityGovernor(options: QualityOptions): QualityGovernor {
  // 今ある仕組みだけを段にする（ポストプロセスと影は、今はこの部屋で使っていないので飛ばす）
  const steps: Step[] = []
  const add = (action: Action) => steps.push({ action, on: false, useless: false, locked: false })
  for (const step of options.order) {
    if (step === 'particles') add({ kind: 'particles' })
    if (step === 'resolution') for (const scale of RESOLUTION_STEPS) add({ kind: 'resolution', scale })
  }

  /** 落とした順（最後に落とした段が末尾） */
  const dropped: Step[] = []
  let warmup = WARMUP_SEC
  let settle = 0
  let sum = 0
  let frames = 0
  let fastChunks = 0
  /** 落とした直後なら、その段と落とす前の平均（次の2秒で効いたか確かめる） */
  let check: { step: Step; before: number } | null = null
  /** 戻した直後なら、その段と、戻してから数えた2秒の回数 */
  let raised: { step: Step; chunks: number } | null = null

  function apply(): void {
    let particles = true
    let scale = 1
    for (const s of steps) {
      if (!s.on) continue
      if (s.action.kind === 'particles') particles = false
      else scale = Math.min(scale, s.action.scale)
    }
    options.setParticlesEnabled(particles)
    options.setPixelRatio(options.basePixelRatio * scale)
  }

  function drop(average: number): void {
    const next = steps.find((s) => !s.on && !s.useless)
    if (!next) return
    next.on = true
    dropped.push(next)
    check = { step: next, before: average }
    apply()
    settle = SETTLE_SEC
  }

  function raise(): void {
    const last = dropped[dropped.length - 1]
    if (!last || last.locked) return
    last.on = false
    dropped.pop()
    raised = { step: last, chunks: 0 }
    apply()
    settle = SETTLE_SEC
  }

  /** 2秒ごとの判断 */
  function judge(average: number): void {
    // 落とした段が効いたか
    if (check) {
      const { step, before } = check
      check = null
      if (average > before * MIN_GAIN) {
        // 効かなかった：元に戻して、もう使わない
        step.on = false
        step.useless = true
        dropped.splice(dropped.indexOf(step), 1)
        apply()
        settle = SETTLE_SEC
        return
      }
    }

    if (raised) raised.chunks++

    if (average > SLOW_SEC) {
      fastChunks = 0
      // 戻した段ですぐ遅くなったら、もう一度落として、その段はもう戻さない
      if (raised && raised.chunks <= FAST_CHUNKS) {
        const { step } = raised
        raised = null
        step.on = true
        step.locked = true
        dropped.push(step)
        apply()
        settle = SETTLE_SEC
        return
      }
      raised = null
      drop(average)
      return
    }
    if (average >= FAST_SEC) {
      fastChunks = 0
      return
    }
    fastChunks++
    if (fastChunks < FAST_CHUNKS) return
    fastChunks = 0
    raise()
  }

  return {
    get level() {
      return dropped.length
    },

    update(dt) {
      // 間隔は描画ループで 0.1 秒に切られている。タブを裏から戻したときの1回だけ長くても、
      // 2秒の平均にはほとんど効かないので、そのまま数える（とても遅い PC で何も数えなくなるのを避ける）
      if (!(dt > 0)) return
      if (warmup > 0) {
        warmup -= dt
        return
      }
      if (settle > 0) {
        settle -= dt
        return
      }
      sum += dt
      frames++
      if (sum < CHUNK_SEC) return
      const average = sum / frames
      sum = 0
      frames = 0
      judge(average)
    },
  }
}
