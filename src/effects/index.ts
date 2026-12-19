// エフェクトのまとめ役。イベントを聞いて、音と粒子を同時に出す（粒子は展示物ごとに違う：bursts.ts）。
// 館内放送（broadcast）の前にはチャイムを鳴らす（chime.ts）。
// Three.js の世界側（React の外）で動く。展示物は直接参照せず、exhibit:touched だけを見る。
//
// main.tsx からの使い方:
//   const effects = createEffects({ parent: scene, events, rng, locate })
//   描画ループの中で effects.update(dt, elapsed)
import * as THREE from 'three'
import type { ExhibitId, GameEventBus, Rng } from '../contracts'
import { type Ambient, createAmbient } from './ambient'
import { createSound } from './audio'
import { createBursts } from './bursts'
import { type Chime, createChime } from './chime'
import { createBeamMotes, createDust, createSoftDotTexture } from './particles'

export interface EffectsOptions {
  /** 粒子を足す先（通常は scene） */
  parent: THREE.Object3D
  events: GameEventBus
  rng: Rng
  /** 展示物の中心（ワールド座標）を返す。分からなければ null。粒はここを基準に飛ぶ */
  locate?: (id: ExhibitId) => THREE.Vector3 | null
  /** false なら粒子を出さない（重いとき用）。音は鳴る。既定は true */
  particles?: boolean
  /** false なら環境音（空調・時計・足音）を出さない。既定は true */
  ambient?: boolean
}

export interface Effects {
  /** 毎フレーム呼ぶ。dt は前フレームからの秒、elapsed は開始からの秒 */
  update(dt: number, elapsed: number): void
  /** 粒子のオン・オフ。重いときに切る */
  setParticlesEnabled(enabled: boolean): void
  /** 環境音のオン・オフ */
  setAmbientEnabled(enabled: boolean): void
  dispose(): void
}

/** locate が無い・位置が分からないときに粒を出す位置（部屋の中央、腰の高さ） */
const FALLBACK_ORIGIN = new THREE.Vector3(0, 1.0, 0)

/**
 * 共有の rng から種を1つだけもらい、エフェクト専用の乱数を作る（mulberry32）。
 * エフェクトが何回乱数を使うかは、音の鳴り終わり（実時間）や粒子のオン・オフで変わる。
 * 共有の rng を直接使うと、他の人の乱数の並びがそれに引きずられて再現できなくなる。
 */
function forkRng(rng: Rng): Rng {
  let s = Math.floor(rng.next() * 0x100000000) >>> 0
  return {
    next() {
      s = (s + 0x6d2b79f5) >>> 0
      let t = s
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    },
  }
}

export function createEffects(options: EffectsOptions): Effects {
  const { parent, events, locate } = options
  const rng = forkRng(options.rng)
  // 環境音は作る時刻（最初に触った時）も、乱数を使う回数（鳴らす予約の数）も実時間で変わる。
  // 粒子や触った音の乱数の並びを乱さないよう、ここで決まった時点で専用の乱数を分けておく
  const ambientRng = forkRng(rng)
  // チャイムも、作る時刻と鳴らす回数（放送の数）が実時間で変わるので専用の乱数にする
  const chimeRng = forkRng(rng)
  let particlesOn = options.particles ?? true
  let ambientOn = options.ambient ?? true
  let disposed = false
  /** 環境音。ブラウザは操作前に音を出させないので、最初に触って音が解禁されてから作る */
  let ambient: Ambient | null = null
  /** チャイム。音が解禁されてから、最初の放送のときに作る */
  let chime: Chime | null = null
  /** 今の怒り段階。チャイムの鳴らし方を変える */
  let anger = 0

  const dotTexture = createSoftDotTexture()
  const dust = createDust(rng, dotTexture)
  const bursts = createBursts(rng, dotTexture)
  const motes = createBeamMotes(rng, dotTexture)
  const sound = createSound({ rng })
  parent.add(dust.object, motes.object, ...bursts.objects)
  applyParticlesVisible()

  function applyParticlesVisible(): void {
    dust.object.visible = particlesOn
    motes.object.visible = particlesOn
    for (const o of bursts.objects) o.visible = particlesOn
  }

  /** 1つが失敗しても、残りの演出は出す */
  function safely(label: string, run: () => void): void {
    try {
      run()
    } catch (error) {
      console.error(`[effects] ${label} failed`, error)
    }
  }

  const origin = new THREE.Vector3()
  const offTouched = events.on('exhibit:touched', ({ id, count }) => {
    // クリックの処理中に届くので、ここで音を解禁できる
    safely('sound', () => {
      sound.unlock()
      sound.playTouch(id, count)
    })
    if (particlesOn) {
      safely('burst', () => bursts.emit(id, origin.copy(locate?.(id) ?? FALLBACK_ORIGIN), count))
    }
  })

  const offBroadcast = events.on('broadcast', () => {
    safely('chime', () => {
      // 触った処理の中で届くことが多いので、ここでも音を解禁しておく（結果の放送は非同期なので解禁済みのはず）
      sound.unlock()
      if (!chime) {
        const out = sound.output()
        if (!out) return
        chime = createChime(out, chimeRng)
      }
      chime.play(anger)
    })
  })
  const offAnger = events.on('anger:changed', ({ level }) => {
    anger = level
  })
  const offMode = events.on('mode:changed', ({ to }) => {
    if (to === 'attract') anger = 0
  })

  // 描画ループを止めないよう、update のエラーは握って1回だけ出す
  let particlesFailed = false
  let ambientFailed = false

  function updateAmbient(): void {
    if (!ambient) {
      const out = sound.output()
      if (!out) return
      // 作った直後はじわっと大きくなる（ambient.ts の FADE_IN_SEC）
      ambient = createAmbient(out, ambientRng)
    }
    ambient.update()
  }

  return {
    update(dt, elapsed) {
      if (disposed) return
      if (particlesOn) {
        try {
          dust.update(dt, elapsed)
          motes.update(dt, elapsed)
          bursts.update(dt, elapsed)
        } catch (error) {
          if (!particlesFailed) {
            particlesFailed = true
            console.error('[effects] particles update failed', error)
          }
        }
      }
      if (ambientOn && !ambientFailed) {
        try {
          updateAmbient()
        } catch (error) {
          // 環境音が壊れても、触った音と粒子は続ける
          ambientFailed = true
          console.error('[effects] ambient failed', error)
        }
      }
    },

    setParticlesEnabled(enabled) {
      particlesOn = enabled
      applyParticlesVisible()
    },

    setAmbientEnabled(enabled) {
      ambientOn = enabled
      safely('ambient', () => ambient?.setEnabled(enabled))
    },

    dispose() {
      if (disposed) return
      disposed = true
      offTouched()
      offBroadcast()
      offAnger()
      offMode()
      parent.remove(dust.object, motes.object, ...bursts.objects)
      dust.dispose()
      motes.dispose()
      bursts.dispose()
      dotTexture.dispose()
      ambient?.dispose()
      ambient = null
      chime?.dispose()
      chime = null
      sound.dispose()
    },
  }
}
