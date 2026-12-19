// 粒子（B7）。空中を漂う埃と、窓の光の筋の中を漂う埃。触ったときに飛ぶ粒は bursts.ts。
// どれも THREE.Points 1つ（描画1回）で、数は最初に決めた上限から増えない。
// 連打しても放置しても、メモリも負荷も増えない。
// 光の筋やスポットの中に入った粒だけが光る（lightGlow.ts）。
import * as THREE from 'three'
import type { Rng } from '../contracts'
import { SUN_DIRECTION } from '../three/lighting'
import { ROOM, WINDOWS } from '../three/room'
import { applyLightGlow, type GlowLook } from './lightGlow'

// ---- 共通 ------------------------------------------------------------------

/** 丸くぼけた点の形。Canvas（DOM）を使わずに作る */
export function createSoftDotTexture(size = 32): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = ((x + 0.5) / size) * 2 - 1
      const dy = ((y + 0.5) / size) * 2 - 1
      const edge = Math.max(0, 1 - Math.hypot(dx, dy))
      const i = (y * size + x) * 4
      data[i] = data[i + 1] = data[i + 2] = 255
      data[i + 3] = Math.round(edge * edge * 255)
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** 範囲の外へ出たら反対側から戻す */
function wrap(v: number, min: number, max: number): number {
  const span = max - min
  if (v < min) return v + span
  if (v > max) return v - span
  return v
}

// ---- 空中の埃 ------------------------------------------------------------------

export interface Dust {
  readonly object: THREE.Points
  update(dt: number, elapsed: number): void
  dispose(): void
}

/** 埃の数 */
const DUST_COUNT = 700
/** 壁・床・天井から離す距離 m */
const DUST_MARGIN = 0.3
/** 埃1粒の大きさ m */
const DUST_SIZE = 0.035
/** 埃の光り方。光の外ではほとんど見えず、光の中で明るく大きくなって瞬く */
const DUST_LOOK: GlowLook = { brighten: 3.2, alphaOutside: 0.35, alphaInside: 1.9, grow: 1.0, twinkle: 0.8 }

export function createDust(rng: Rng, map: THREE.Texture): Dust {
  const minX = -ROOM.width / 2 + DUST_MARGIN
  const maxX = ROOM.width / 2 - DUST_MARGIN
  const minY = DUST_MARGIN
  const maxY = ROOM.height - DUST_MARGIN
  const minZ = -ROOM.depth / 2 + DUST_MARGIN
  const maxZ = ROOM.depth / 2 - DUST_MARGIN
  const between = (a: number, b: number) => a + rng.next() * (b - a)

  const positions = new Float32Array(DUST_COUNT * 3)
  /** 1粒ごとの流れ m/s */
  const drift = new Float32Array(DUST_COUNT * 3)
  /** 1粒ごとの揺れのずれ。全部が同じ動きにならないように */
  const phase = new Float32Array(DUST_COUNT)
  for (let i = 0; i < DUST_COUNT; i++) {
    positions[i * 3] = between(minX, maxX)
    positions[i * 3 + 1] = between(minY, maxY)
    positions[i * 3 + 2] = between(minZ, maxZ)
    drift[i * 3] = between(-0.04, 0.04)
    drift[i * 3 + 1] = between(-0.012, 0.008) // わずかに沈みがち
    drift[i * 3 + 2] = between(-0.04, 0.04)
    phase[i] = rng.next() * Math.PI * 2
  }

  const geometry = new THREE.BufferGeometry()
  const attribute = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', attribute)
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase.map((p) => p / (Math.PI * 2)), 1))
  const material = new THREE.PointsMaterial({
    size: DUST_SIZE,
    map,
    color: 0xfff1d6,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  })
  const glow = applyLightGlow(material, DUST_LOOK, 'dust')
  const points = new THREE.Points(geometry, material)
  points.name = 'dust'
  // 粒が部屋中を動くので、見えない判定（視錐台カリング）で消えないようにする
  points.frustumCulled = false

  return {
    object: points,
    update(dt, elapsed) {
      for (let i = 0; i < DUST_COUNT; i++) {
        const p = phase[i]
        const j = i * 3
        // 一定の流れに、ゆっくりした揺れを足す（等速で動く物を置かない）
        positions[j] = wrap(positions[j] + (drift[j] + Math.sin(elapsed * 0.3 + p) * 0.02) * dt, minX, maxX)
        positions[j + 1] = wrap(
          positions[j + 1] + (drift[j + 1] + Math.cos(elapsed * 0.23 + p * 1.7) * 0.01) * dt,
          minY,
          maxY,
        )
        positions[j + 2] = wrap(
          positions[j + 2] + (drift[j + 2] + Math.sin(elapsed * 0.17 + p * 2.3) * 0.02) * dt,
          minZ,
          maxZ,
        )
      }
      attribute.needsUpdate = true
      glow.setTime(elapsed)
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}

// ---- 窓の光の筋の中を漂う埃 ------------------------------------------------------------
// 部屋中の埃だけでは、細い光の筋に入る粒が少なすぎるので、筋の中だけを漂う埃を足す。
// 位置は「窓のどこから入って、光の向きにどれだけ進んだか」で持ち、筋の端で反対側へ折り返す。
// 筋の端では光らない（lightGlow.ts）ので、折り返しは目に見えない。

export interface BeamMotes {
  readonly object: THREE.Points
  update(dt: number, elapsed: number): void
  dispose(): void
}

/** 窓1つあたりの埃の数 */
const MOTES_PER_WINDOW = 320
/** 光の筋の中の埃の大きさ m */
const MOTE_SIZE = 0.03
const MOTE_LOOK: GlowLook = { brighten: 3.4, alphaOutside: 0.2, alphaInside: 1.9, grow: 1.1, twinkle: 0.9 }

export function createBeamMotes(rng: Rng, map: THREE.Texture): BeamMotes {
  const between = (a: number, b: number) => a + rng.next() * (b - a)
  const [dx, dy, dz] = SUN_DIRECTION
  const count = MOTES_PER_WINDOW * WINDOWS.length

  /** 何番目の窓か */
  const windowOf = new Uint8Array(count)
  /** 窓の中心からの横のずれ m */
  const across = new Float32Array(count)
  /** 窓の下端からの高さ m */
  const up = new Float32Array(count)
  /** 窓から光の向きに進んだ距離 m */
  const travel = new Float32Array(count)
  /** それぞれの動きの速さ m/s */
  const velocity = new Float32Array(count * 3)
  const phase = new Float32Array(count)

  /** 窓の高さ h から入った光が床に着くまでの距離 */
  const maxTravel = (w: number, h: number) => (WINDOWS[w].sillY + h) / -dy
  const topOf = (w: number) => WINDOWS[w].rectH + WINDOWS[w].width / 2

  for (let i = 0; i < count; i++) {
    const w = i % WINDOWS.length
    windowOf[i] = w
    across[i] = between(-WINDOWS[w].width / 2, WINDOWS[w].width / 2)
    up[i] = between(0, topOf(w))
    travel[i] = between(0, maxTravel(w, up[i]))
    velocity[i * 3] = between(-0.03, 0.03)
    velocity[i * 3 + 1] = between(-0.02, 0.012) // わずかに沈みがち
    velocity[i * 3 + 2] = between(-0.06, 0.06)
    phase[i] = rng.next()
  }

  const positions = new Float32Array(count * 3)
  const geometry = new THREE.BufferGeometry()
  const positionAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', positionAttr)
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
  const material = new THREE.PointsMaterial({
    size: MOTE_SIZE,
    map,
    color: 0xfff1d6,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  })
  const glow = applyLightGlow(material, MOTE_LOOK, 'motes')
  const points = new THREE.Points(geometry, material)
  points.name = 'beam-motes'
  points.frustumCulled = false

  function place(i: number): void {
    const o = WINDOWS[windowOf[i]]
    const j = i * 3
    positions[j] = o.planeX + dx * travel[i]
    positions[j + 1] = o.sillY + up[i] + dy * travel[i]
    positions[j + 2] = o.centerZ + across[i] + dz * travel[i]
  }
  for (let i = 0; i < count; i++) place(i)

  return {
    object: points,
    update(dt, elapsed) {
      for (let i = 0; i < count; i++) {
        const w = windowOf[i]
        const half = WINDOWS[w].width / 2
        const p = phase[i] * Math.PI * 2
        const j = i * 3
        // 一定の流れに、ゆっくりした揺れを足す
        across[i] = wrap(across[i] + (velocity[j] + Math.sin(elapsed * 0.4 + p) * 0.015) * dt, -half, half)
        up[i] = wrap(up[i] + (velocity[j + 1] + Math.cos(elapsed * 0.3 + p * 1.7) * 0.01) * dt, 0, topOf(w))
        travel[i] = wrap(travel[i] + (velocity[j + 2] + Math.sin(elapsed * 0.2 + p * 2.3) * 0.02) * dt, 0, maxTravel(w, up[i]))
        place(i)
      }
      positionAttr.needsUpdate = true
      glow.setTime(elapsed)
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
