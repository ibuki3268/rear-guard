// エフェクトのまとめ役。イベントを聞いて、音と粒子を同時に出す。
// Three.js の世界側（React の外）で動く。展示物は直接参照せず、exhibit:touched だけを見る。
//
// main.tsx からの使い方:
//   const effects = createEffects({ parent: scene, events, rng, locate })
//   描画ループの中で effects.update(dt, elapsed)
import * as THREE from 'three'
import type { ExhibitId, GameEventBus, Rng } from '../contracts'
import { createSound } from './audio'
import { createBeamMotes, createBurst, createDust, createSoftDotTexture } from './particles'

export interface EffectsOptions {
  /** 粒子を足す先（通常は scene） */
  parent: THREE.Object3D
  events: GameEventBus
  rng: Rng
  /** 展示物の中心（ワールド座標）を返す。分からなければ null。粉はここから舞う */
  locate?: (id: ExhibitId) => THREE.Vector3 | null
  /** false なら粒子を出さない（重いとき用）。音は鳴る。既定は true */
  particles?: boolean
}

export interface Effects {
  /** 毎フレーム呼ぶ。dt は前フレームからの秒、elapsed は開始からの秒 */
  update(dt: number, elapsed: number): void
  /** 粒子のオン・オフ。重いときに切る */
  setParticlesEnabled(enabled: boolean): void
  dispose(): void
}

/** locate が無い・位置が分からないときに粉を出す位置（部屋の中央、腰の高さ） */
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
  let particlesOn = options.particles ?? true
  let disposed = false

  const dotTexture = createSoftDotTexture()
  const dust = createDust(rng, dotTexture)
  const burst = createBurst(rng, dotTexture)
  const motes = createBeamMotes(rng, dotTexture)
  const sound = createSound({ rng })
  parent.add(dust.object, motes.object, burst.object)
  applyParticlesVisible()

  function applyParticlesVisible(): void {
    dust.object.visible = particlesOn
    motes.object.visible = particlesOn
    burst.object.visible = particlesOn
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
      safely('burst', () => burst.emit(origin.copy(locate?.(id) ?? FALLBACK_ORIGIN)))
    }
  })

  // 描画ループを止めないよう、update のエラーは握って1回だけ出す
  let updateFailed = false

  return {
    update(dt, elapsed) {
      if (disposed || !particlesOn) return
      try {
        dust.update(dt, elapsed)
        motes.update(dt, elapsed)
        burst.update(dt, elapsed)
      } catch (error) {
        if (!updateFailed) {
          updateFailed = true
          console.error('[effects] update failed', error)
        }
      }
    },

    setParticlesEnabled(enabled) {
      particlesOn = enabled
      applyParticlesVisible()
    },

    dispose() {
      if (disposed) return
      disposed = true
      offTouched()
      parent.remove(dust.object, motes.object, burst.object)
      dust.dispose()
      motes.dispose()
      burst.dispose()
      dotTexture.dispose()
      sound.dispose()
    },
  }
}
