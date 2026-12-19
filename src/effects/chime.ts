// 館内放送の前のチャイム（ピンポンパンポーン）。WebAudio で鐘の音を合成し、館の広い反響をかける。
// 怒り段階が上がるほど、低く・速く・濁った音になる。
// 時刻は ctx.currentTime（音を出す側の時計）を使う（ambient.ts と同じ考え方）。
import type { Rng } from '../contracts'
import { type AudioOutput, createImpulse } from './ambient'

export interface Chime {
  /** チャイムを鳴らす。前のチャイムが鳴っている間は鳴らさない（連打で重ならない） */
  play(anger: number): void
  dispose(): void
}

/** チャイム全体の音量 */
const CHIME_GAIN = 0.32
/** 反響の長さ（秒）と戻りの量。館内放送らしい、広い場所の響き */
const REVERB_SEC = 2.4
const REVERB_WET = 0.55
/** 前のチャイムの最後の音が鳴り終わってから、次を受け付けるまでの間（秒） */
const REST_SEC = 0.6
/** 指数で変化させるときの「ほぼ無音」 */
const SILENT = 0.0001

interface ChimeStyle {
  /** 音の高さ（半音の数、基準の音から）。順に鳴らす */
  notes: readonly number[]
  /** 音と音の間（秒） */
  gap: number
  /** 1音の余韻（秒） */
  ring: number
  /** 全体を何半音ずらすか（下げるほど暗い） */
  shift: number
  /** 2つ目の音をどれだけずらして重ねるか（セント）。大きいほど濁る */
  detune: number
  /** 歪ませる量（0 = なし） */
  drive: number
}

/** 基準の音 Hz（F5） */
const ROOT_HZ = 698.46

/** 怒り段階ごとの鳴らし方。0〜1 は上がっていく4音、2〜3 は短く崩れていく */
const STYLES: readonly ChimeStyle[] = [
  { notes: [0, 4, 7, 12], gap: 0.3, ring: 1.6, shift: 0, detune: 3, drive: 0 },
  { notes: [0, 4, 7, 12], gap: 0.24, ring: 1.3, shift: -1, detune: 8, drive: 0 },
  { notes: [0, 3, 6, 3], gap: 0.18, ring: 0.9, shift: -5, detune: 22, drive: 0.25 },
  { notes: [0, 6, 0, 6], gap: 0.12, ring: 0.6, shift: -9, detune: 45, drive: 0.6 },
]

export function createChime(out: AudioOutput, rng: Rng): Chime {
  const { ctx } = out
  const bus = ctx.createGain()
  bus.gain.value = CHIME_GAIN
  bus.connect(out.destination)

  const reverb = ctx.createConvolver()
  reverb.buffer = createImpulse(ctx, rng, REVERB_SEC)
  const wet = ctx.createGain()
  wet.gain.value = REVERB_WET
  reverb.connect(wet).connect(bus)

  let busyUntil = 0
  let disposed = false
  /** 鳴っている途中のチャイムの歪み。片付けで外す */
  const shapers = new Set<WaveShaperNode>()

  /**
   * 歪み（怒ったとき用）。チャイムごとに作る。1つを使い回して曲線を差し替えると、
   * 鳴っている途中の音の歪み方が急に変わってプツッと鳴るため
   */
  function createShaper(drive: number): WaveShaperNode {
    const n = 256
    const curve = new Float32Array(n)
    const k = drive * 40
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1
      curve[i] = k > 0 ? ((1 + k) * x) / (1 + k * Math.abs(x)) : x
    }
    const shaper = ctx.createWaveShaper()
    shaper.oversample = '2x'
    shaper.curve = curve
    shaper.connect(bus)
    shaper.connect(reverb)
    shapers.add(shaper)
    return shaper
  }

  /** 鐘の1音：基音と、少し濁った2つ目の音、鐘らしい高い倍音（整数倍でない）。鳴り終わったら onEnd を呼ぶ */
  function strike(
    shaper: WaveShaperNode,
    freq: number,
    t: number,
    style: ChimeStyle,
    level: number,
    onEnd?: () => void,
  ): void {
    const end = t + style.ring
    const env = ctx.createGain()
    env.gain.setValueAtTime(SILENT, t)
    env.gain.exponentialRampToValueAtTime(level, t + 0.006)
    env.gain.exponentialRampToValueAtTime(SILENT, end)
    env.connect(shaper)

    const partials: readonly (readonly [number, number, number])[] = [
      // [倍率, 音量, 余韻の割合]
      [1, 1, 1],
      [2.76, 0.28, 0.45],
      [5.4, 0.1, 0.2],
    ]
    const nodes: AudioNode[] = [env]
    for (const [ratio, gain, ringRatio] of partials) {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = freq * ratio
      const g = ctx.createGain()
      g.gain.setValueAtTime(gain, t)
      g.gain.exponentialRampToValueAtTime(SILENT, t + style.ring * ringRatio)
      osc.connect(g).connect(env)
      osc.start(t)
      osc.stop(end)
      nodes.push(osc, g)
    }
    // 少しずらした音を重ねて、うなり（濁り）を作る
    const beat = ctx.createOscillator()
    beat.type = 'sine'
    beat.frequency.value = freq
    beat.detune.value = style.detune * (rng.next() < 0.5 ? -1 : 1)
    const beatGain = ctx.createGain()
    beatGain.gain.value = 0.6
    beat.connect(beatGain).connect(env)
    beat.start(t)
    beat.stop(end)
    nodes.push(beat, beatGain)

    // 鳴り終わったらつなぎを外す
    beat.onended = () => {
      for (const node of nodes) node.disconnect()
      onEnd?.()
    }
  }

  return {
    play(anger) {
      if (disposed || ctx.state === 'closed') return
      const now = ctx.currentTime
      if (now < busyUntil) return
      const level = Number.isFinite(anger) ? Math.floor(anger) : 0
      const style = STYLES[Math.min(STYLES.length - 1, Math.max(0, level))]
      const shaper = createShaper(style.drive)
      const t0 = now + 0.02
      const last = style.notes.length - 1
      style.notes.forEach((semi, i) => {
        const freq = ROOT_HZ * Math.pow(2, (semi + style.shift) / 12)
        // 最後の音を少しだけ強く。最後の音が鳴り終わったら、このチャイムの歪みを外す
        const onEnd = i === last ? () => {
          shaper.disconnect()
          shapers.delete(shaper)
        } : undefined
        strike(shaper, freq, t0 + i * style.gap, style, i === last ? 0.5 : 0.4, onEnd)
      })
      // 最後の音の余韻が消えるまで、次のチャイムは鳴らさない
      busyUntil = t0 + last * style.gap + style.ring + REST_SEC
    },

    dispose() {
      disposed = true
      for (const shaper of shapers) shaper.disconnect()
      shapers.clear()
      for (const node of [reverb, wet, bus]) node.disconnect()
    },
  }
}
