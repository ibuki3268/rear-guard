// 音（A6）。WebAudio で合成し、外部の音声ファイルは使わない。
// ブラウザはユーザー操作の前に音を出させない。そのため AudioContext は
// クリックの処理中（unlock）に初めて作る。
import type { ExhibitId, Rng } from '../contracts'
import type { AudioOutput } from './ambient'

export interface Sound {
  /** ユーザー操作の処理中に呼ぶ。初回は AudioContext を作り、止まっていれば再開する */
  unlock(): void
  /** 触った音。count（通算回数）が増えるほど、少し強く高くなる */
  playTouch(id: ExhibitId, count: number): void
  /** 環境音などをつなぐ出力先。まだ unlock されていなければ null */
  output(): AudioOutput | null
  dispose(): void
}

/** 全体の音量 */
const MASTER_GAIN = 0.8
/** 同時に鳴らす触った音の上限。連打しても音が積み上がって割れないようにする */
const MAX_VOICES = 8
/** 使い回す白色ノイズの長さ（秒） */
const NOISE_SEC = 1
/** 回数による強まりの上限。何回触ってもここで頭打ち */
const MAX_ESCALATION = 5

interface TouchTone {
  /** 胴鳴りの高さ Hz */
  freq: number
  /** 胴鳴りの余韻（秒） */
  ring: number
  /** 当たった瞬間のカチッという音の帯域 Hz */
  click: number
}

/** 展示物ごとの触った音。素材の違いを音の高さと余韻で出す */
const TOUCH_TONES: Record<ExhibitId, TouchTone> = {
  vase: { freq: 520, ring: 0.5, click: 3200 }, // 陶器：高めで少し響く
  statue: { freq: 140, ring: 0.25, click: 1800 }, // 石：低く短い
  aquarium: { freq: 880, ring: 0.7, click: 5000 }, // ガラス：高く長く鳴る
  painting: { freq: 220, ring: 0.15, click: 1200 }, // 額縁の木：乾いた音
  dino: { freq: 180, ring: 0.3, click: 2400 }, // 骨：カラッと
}

/** 指数で変化させるときの「ほぼ無音」。0 は指数カーブに使えない */
const SILENT = 0.0001

export function createSound({ rng }: { rng: Rng }): Sound {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let noise: AudioBuffer | null = null
  let voices = 0
  let disposed = false

  /** 初回だけ作る。WebAudio が使えない環境では null（音なしで続行） */
  function ensure(): AudioContext | null {
    if (disposed) return null
    if (ctx) return ctx
    if (typeof AudioContext === 'undefined') return null

    const c = new AudioContext()
    // 音量 → 圧縮（重なっても割れない）→ スピーカー
    const gain = c.createGain()
    gain.gain.value = MASTER_GAIN
    const compressor = c.createDynamicsCompressor()
    gain.connect(compressor).connect(c.destination)

    // ノイズは最初に1回だけ作り、毎回ちがう位置から切り出して使う
    const buffer = c.createBuffer(1, Math.floor(c.sampleRate * NOISE_SEC), c.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = rng.next() * 2 - 1

    ctx = c
    master = gain
    noise = buffer
    return c
  }

  return {
    unlock() {
      const c = ensure()
      if (c && c.state === 'suspended') {
        c.resume().catch((error: unknown) => console.warn('[sound] resume failed', error))
      }
    },

    playTouch(id, count) {
      // 再開待ち（suspended）の間に予約した音は、再開した時点で鳴る
      if (!ctx || !master || !noise || ctx.state === 'closed') return
      if (voices >= MAX_VOICES) return

      const c = ctx
      const tone = TOUCH_TONES[id]
      const step = Math.min(Math.max(count, 1), MAX_ESCALATION) - 1
      const level = 0.5 + step * 0.08
      // 毎回わずかに高さを揺らす。同じ音の繰り返しは機械っぽく聞こえる
      const jitter = 1 + (rng.next() - 0.5) * 0.06
      const freq = tone.freq * jitter * (1 + step * 0.04)
      const t = c.currentTime
      const end = t + 0.1 + tone.ring

      // 胴鳴り：少し高い音から本来の高さへ落ち、余韻を残して消える
      const osc = c.createOscillator()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq * 1.6, t)
      osc.frequency.exponentialRampToValueAtTime(freq, t + 0.03)
      const body = c.createGain()
      body.gain.setValueAtTime(SILENT, t)
      body.gain.exponentialRampToValueAtTime(level, t + 0.004)
      body.gain.exponentialRampToValueAtTime(SILENT, end)
      osc.connect(body).connect(master)

      // 当たりの瞬間：ノイズを帯域で絞った短いカチッ
      const hit = c.createBufferSource()
      hit.buffer = noise
      const band = c.createBiquadFilter()
      band.type = 'bandpass'
      band.frequency.value = tone.click
      band.Q.value = 1.2
      const hitGain = c.createGain()
      hitGain.gain.setValueAtTime(level * 0.9, t)
      hitGain.gain.exponentialRampToValueAtTime(SILENT, t + 0.07)
      hit.connect(band).connect(hitGain).connect(master)

      osc.start(t)
      osc.stop(end)
      hit.start(t, rng.next() * (NOISE_SEC - 0.2), 0.12)

      voices++
      // 鳴り終わったらつなぎを外す。放置しても部品が溜まらないようにする
      osc.onended = () => {
        voices = Math.max(0, voices - 1)
        for (const node of [osc, body, hit, band, hitGain]) node.disconnect()
      }
    },

    output() {
      if (!ctx || !master || ctx.state === 'closed') return null
      return { ctx, destination: master }
    },

    dispose() {
      disposed = true
      const c = ctx
      ctx = null
      master = null
      noise = null
      c?.close().catch(() => {})
    },
  }
}
