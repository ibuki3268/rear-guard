// 環境音（A6）。空調・時計（カチ）・遠い足音を WebAudio で合成して、館の静けさを作る。
// 外部の音声ファイルは使わない。
//
// 時計の音と足音は、描画ループから毎フレーム update() を呼んでもらい、
// 少し先（LOOKAHEAD 秒）までの分を AudioContext の時刻で予約していく。
// 予約の時刻には ctx.currentTime（音を出す側の時計）を使う。WebAudio で時刻どおりに鳴らす唯一の方法で、
// 画面側の時刻（clock）とは別物として扱う。
import type { Rng } from '../contracts'

/** 環境音の出力先。audio.ts の Sound.output() が返す */
export interface AudioOutput {
  readonly ctx: AudioContext
  /** ここにつなぐと全体の音量と圧縮を通ってスピーカーへ出る */
  readonly destination: AudioNode
}

export interface Ambient {
  /** 毎フレーム呼ぶ。時計と足音を少し先まで予約する */
  update(): void
  /** 環境音のオン・オフ。切っても予約済みの音が急に途切れないよう、音量をすっと下げる */
  setEnabled(enabled: boolean): void
  dispose(): void
}

// ---- 音量と時間（すべて「触った音」より十分小さくする） ------------------------------

/** 環境音全体の音量 */
const AMBIENT_GAIN = 1
/** 反響の戻りの量 */
const REVERB_WET = 0.7
/** 反響の長さ s。石造りの広い部屋 */
const REVERB_SEC = 2.4

/** 空調の音量 */
const HVAC_GAIN = 0.07
/** 空調の明るさ Hz。低いほどこもる */
const HVAC_CUTOFF = 280
/** 空調の強弱の速さ Hz（約14秒で1周） */
const HVAC_SWAY_HZ = 0.07
/** 空調のループの長さ s。短いと繰り返しが聞こえる */
const HVAC_LOOP_SEC = 6
/** 鳴り始めにじわっと大きくする時間 s */
const FADE_IN_SEC = 3

/** 時計の音量 */
const CLOCK_GAIN = 0.05
/** 時計の位置（-1 左 〜 +1 右） */
const CLOCK_PAN = 0.45
/** 時計の反響への送り */
const CLOCK_SEND = 0.35

/** 足音の音量（一番近づいたとき） */
const STEP_GAIN = 0.09
/** 足音の反響への送り。遠い足音なので、ほぼ反響で聞かせる */
const STEP_SEND = 1.2
/** 足音の直接音の量 */
const STEP_DRY = 0.3
/** 通り過ぎる人と人の間隔 s */
const WALK_GAP: readonly [number, number] = [10, 25]
/** 1人あたりの歩数 */
const WALK_STEPS: readonly [number, number] = [5, 10]
/** 歩く速さ（1歩の間隔 s） */
const STEP_INTERVAL: readonly [number, number] = [0.48, 0.62]

/** どこまで先の音を予約するか s。フレームが多少飛んでも途切れない長さ */
const LOOKAHEAD = 0.3
/** 指数で変化させるときの「ほぼ無音」 */
const SILENT = 0.0001

export function createAmbient(out: AudioOutput, rng: Rng): Ambient {
  const { ctx } = out
  const between = (a: number, b: number) => a + rng.next() * (b - a)
  let disposed = false

  // ---- 共通の経路：環境音のまとめ → 出力。反響もここへ戻す ----
  const bus = ctx.createGain()
  bus.gain.setValueAtTime(SILENT, ctx.currentTime)
  bus.gain.exponentialRampToValueAtTime(AMBIENT_GAIN, ctx.currentTime + FADE_IN_SEC)
  bus.connect(out.destination)

  const reverb = ctx.createConvolver()
  reverb.buffer = createImpulse(ctx, rng, REVERB_SEC)
  const wet = ctx.createGain()
  wet.gain.value = REVERB_WET
  reverb.connect(wet).connect(bus)

  /** 足音・時計に使う短い白色ノイズ */
  const noise = createWhiteNoise(ctx, rng, 0.5)

  // ---- 空調：こもったブラウンノイズを鳴らし続け、ゆっくり強弱をつける ----
  const hvac = ctx.createBufferSource()
  hvac.buffer = createBrownNoiseLoop(ctx, rng, HVAC_LOOP_SEC)
  hvac.loop = true
  const hvacFilter = ctx.createBiquadFilter()
  hvacFilter.type = 'lowpass'
  hvacFilter.frequency.value = HVAC_CUTOFF
  const hvacGain = ctx.createGain()
  hvacGain.gain.value = HVAC_GAIN
  const sway = ctx.createOscillator()
  sway.frequency.value = HVAC_SWAY_HZ
  const swayDepth = ctx.createGain()
  swayDepth.gain.value = HVAC_GAIN * 0.3
  sway.connect(swayDepth).connect(hvacGain.gain)
  hvac.connect(hvacFilter).connect(hvacGain).connect(bus)
  hvac.start()
  sway.start()

  // ---- 時計と足音の予約 ----
  let nextTick = ctx.currentTime + 0.5
  let nextWalk = ctx.currentTime + between(4, 10)

  /** 鳴り終わったらつなぎを外す。放置しても部品が溜まらないようにする */
  function cleanupOnEnd(source: AudioScheduledSourceNode, nodes: AudioNode[]): void {
    source.onended = () => {
      for (const node of nodes) node.disconnect()
    }
  }

  /** 時計の「カチ」 */
  function tick(t: number): void {
    const click = ctx.createBufferSource()
    click.buffer = noise
    const band = ctx.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 3400
    band.Q.value = 7
    const clickGain = ctx.createGain()
    clickGain.gain.setValueAtTime(CLOCK_GAIN, t)
    clickGain.gain.exponentialRampToValueAtTime(SILENT, t + 0.02)

    // 金属の小さな鳴り
    const ring = ctx.createOscillator()
    ring.frequency.value = 2300
    const ringGain = ctx.createGain()
    ringGain.gain.setValueAtTime(CLOCK_GAIN * 0.35, t)
    ringGain.gain.exponentialRampToValueAtTime(SILENT, t + 0.04)

    const pan = ctx.createStereoPanner()
    pan.pan.value = CLOCK_PAN
    const send = ctx.createGain()
    send.gain.value = CLOCK_SEND

    click.connect(band).connect(clickGain).connect(pan)
    ring.connect(ringGain).connect(pan)
    pan.connect(bus)
    pan.connect(send).connect(reverb)

    click.start(t, rng.next() * 0.4, 0.05)
    ring.start(t)
    ring.stop(t + 0.05)
    cleanupOnEnd(ring, [click, band, clickGain, ring, ringGain, pan, send])
  }

  /** 足音1歩。level は 0〜1（近さ）、panValue は左右の位置 */
  function step(t: number, level: number, panValue: number): void {
    const g = STEP_GAIN * level * between(0.8, 1)

    // 靴底の「ザッ」
    const scuff = ctx.createBufferSource()
    scuff.buffer = noise
    const low = ctx.createBiquadFilter()
    low.type = 'lowpass'
    low.frequency.value = between(500, 800)
    const scuffGain = ctx.createGain()
    scuffGain.gain.setValueAtTime(SILENT, t)
    scuffGain.gain.exponentialRampToValueAtTime(g, t + 0.006)
    scuffGain.gain.exponentialRampToValueAtTime(SILENT, t + 0.12)

    // かかとの「トン」
    const thump = ctx.createOscillator()
    thump.frequency.setValueAtTime(between(75, 95), t)
    thump.frequency.exponentialRampToValueAtTime(45, t + 0.1)
    const thumpGain = ctx.createGain()
    thumpGain.gain.setValueAtTime(SILENT, t)
    thumpGain.gain.exponentialRampToValueAtTime(g * 0.9, t + 0.005)
    thumpGain.gain.exponentialRampToValueAtTime(SILENT, t + 0.13)

    const pan = ctx.createStereoPanner()
    pan.pan.value = panValue
    const dry = ctx.createGain()
    dry.gain.value = STEP_DRY
    const send = ctx.createGain()
    send.gain.value = STEP_SEND

    scuff.connect(low).connect(scuffGain).connect(pan)
    thump.connect(thumpGain).connect(pan)
    pan.connect(dry).connect(bus)
    pan.connect(send).connect(reverb)

    scuff.start(t, rng.next() * 0.3, 0.15)
    thump.start(t)
    thump.stop(t + 0.15)
    cleanupOnEnd(thump, [scuff, low, scuffGain, thump, thumpGain, pan, dry, send])
  }

  /** 1人が廊下を通り過ぎる。近づいて遠ざかり、左右どちらかへ抜けていく。歩き終わる時刻を返す */
  function walk(start: number): number {
    const steps = Math.round(between(WALK_STEPS[0], WALK_STEPS[1]))
    const interval = between(STEP_INTERVAL[0], STEP_INTERVAL[1])
    const direction = rng.next() < 0.5 ? -1 : 1
    for (let i = 0; i < steps; i++) {
      const progress = steps > 1 ? i / (steps - 1) : 0.5 // 0 = 来はじめ、1 = 去り際
      const level = Math.sin(progress * Math.PI) * 0.8 + 0.2 // 真ん中で一番近い
      const panValue = direction * (progress * 2 - 1) * 0.8
      // 人の歩みは均一ではないので、間隔を少し揺らす
      step(start + i * interval + between(-0.02, 0.02), level, panValue)
    }
    return start + steps * interval
  }

  return {
    update() {
      if (disposed || ctx.state !== 'running') return
      const now = ctx.currentTime

      // タブが裏にいた等で予定が過去になっていたら、まとめて鳴らさずに今から数え直す
      if (nextTick < now) nextTick = now + 0.05
      while (nextTick < now + LOOKAHEAD) {
        tick(nextTick)
        nextTick += 1
      }

      if (nextWalk < now) nextWalk = now + 0.05
      if (nextWalk < now + LOOKAHEAD) {
        const end = walk(nextWalk)
        nextWalk = end + between(WALK_GAP[0], WALK_GAP[1])
      }
    },

    setEnabled(enabled) {
      if (disposed) return
      const t = ctx.currentTime
      bus.gain.cancelScheduledValues(t)
      bus.gain.setValueAtTime(Math.max(bus.gain.value, SILENT), t)
      bus.gain.exponentialRampToValueAtTime(enabled ? AMBIENT_GAIN : SILENT, t + 0.5)
    },

    dispose() {
      if (disposed) return
      disposed = true
      for (const source of [hvac, sway]) {
        try {
          source.stop()
        } catch {
          // すでに止まっている
        }
      }
      for (const node of [hvac, hvacFilter, hvacGain, sway, swayDepth, reverb, wet, bus]) node.disconnect()
    },
  }
}

// ---- 音の素材づくり（起動時に1回だけ） ------------------------------------------------

function createWhiteNoise(ctx: AudioContext, rng: Rng, sec: number): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = rng.next() * 2 - 1
  return buffer
}

/**
 * ブラウンノイズ（低い音が多い「ゴー」というノイズ）を、継ぎ目なくループできる形で作る。
 * 末尾を先頭に少しずつ重ねて、ループの継ぎ目で「プツッ」と鳴らないようにする。
 */
function createBrownNoiseLoop(ctx: AudioContext, rng: Rng, sec: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * sec)
  const fade = Math.floor(ctx.sampleRate * 0.5)
  const raw = new Float32Array(length + fade)
  let last = 0
  for (let i = 0; i < raw.length; i++) {
    last = (last + 0.02 * (rng.next() * 2 - 1)) / 1.02
    raw[i] = last * 3.5
  }
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) {
    if (i < fade) {
      const k = i / fade
      data[i] = raw[i] * k + raw[length + i] * (1 - k)
    } else {
      data[i] = raw[i]
    }
  }
  return buffer
}

/** 反響の素（インパルス応答）。だんだん小さくなるノイズを左右別々に作ると、広い部屋の響きになる */
export function createImpulse(ctx: AudioContext, rng: Rng, sec: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * sec)
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch)
    for (let i = 0; i < length; i++) {
      const decay = Math.pow(1 - i / length, 3)
      data[i] = (rng.next() * 2 - 1) * decay
    }
  }
  return buffer
}
