// 粒子（B7）。空中を漂う埃と、触ったときに舞う粉。
// どちらも THREE.Points 1つ（描画1回）で、数は最初に決めた上限から増えない。
// 連打しても放置しても、メモリも負荷も増えない。
import * as THREE from 'three'
import type { Rng } from '../contracts'
import { ROOM } from '../three/room'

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
const DUST_COUNT = 500
/** 壁・床・天井から離す距離 m */
const DUST_MARGIN = 0.3
/** 埃1粒の大きさ m */
const DUST_SIZE = 0.035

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
  const material = new THREE.PointsMaterial({
    size: DUST_SIZE,
    map,
    color: 0xfff1d6,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  })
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
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}

// ---- 触ったときに舞う粉 ------------------------------------------------------------

export interface Burst {
  readonly object: THREE.Points
  /** origin（ワールド座標）から粉を噴き出す */
  emit(origin: THREE.Vector3, amount?: number): void
  update(dt: number): void
  dispose(): void
}

/** 同時に存在できる粉の上限。超えたら古い粒から使い回す */
const BURST_MAX = 320
/** 1回で噴き出す数 */
const BURST_AMOUNT = 48
/** 粉1粒の大きさ m */
const BURST_SIZE = 0.06
/** 重力 m/s²。埃なのでゆっくり落ちる */
const BURST_GRAVITY = -0.5
/** 空気抵抗。大きいほど早く止まる */
const BURST_DRAG = 2.2
/** 噴き出す速さ m/s */
const BURST_SPEED: readonly [number, number] = [0.6, 2.0]
/** 寿命 s */
const BURST_LIFE: readonly [number, number] = [1.0, 2.2]
/** 噴き出し口の広がり m */
const BURST_SPREAD = 0.15
const BURST_COLOR = new THREE.Color(0xe8dcc4)

export function createBurst(rng: Rng, map: THREE.Texture): Burst {
  const between = (a: number, b: number) => a + rng.next() * (b - a)

  const positions = new Float32Array(BURST_MAX * 3)
  const colors = new Float32Array(BURST_MAX * 3) // 黒 = 見えない（加算合成のため）
  const velocity = new Float32Array(BURST_MAX * 3)
  const life = new Float32Array(BURST_MAX) // 残り寿命。0 以下は止まっている粒
  const maxLife = new Float32Array(BURST_MAX)
  /** 次に使う粒の番号。一周したら古い粒を上書きする */
  let cursor = 0
  /** 動いている粒があるか。無ければ update を丸ごと飛ばす */
  let active = false

  const geometry = new THREE.BufferGeometry()
  const positionAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage)
  const colorAttr = new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', positionAttr)
  geometry.setAttribute('color', colorAttr)
  const material = new THREE.PointsMaterial({
    size: BURST_SIZE,
    map,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    // 加算合成：色を暗くするほど透明になる。粒ごとに薄れさせられる
    blending: THREE.AdditiveBlending,
  })
  const points = new THREE.Points(geometry, material)
  points.name = 'burst'
  points.frustumCulled = false

  return {
    object: points,

    emit(origin, amount = BURST_AMOUNT) {
      const n = Math.min(amount, BURST_MAX)
      for (let k = 0; k < n; k++) {
        const i = cursor
        cursor = (cursor + 1) % BURST_MAX
        const j = i * 3
        positions[j] = origin.x + between(-BURST_SPREAD, BURST_SPREAD)
        positions[j + 1] = origin.y + between(-BURST_SPREAD, BURST_SPREAD)
        positions[j + 2] = origin.z + between(-BURST_SPREAD, BURST_SPREAD)
        // 上向きに寄せた全方向へ
        const angle = rng.next() * Math.PI * 2
        const up = between(0.2, 1)
        const side = Math.sqrt(1 - up * up)
        const speed = between(BURST_SPEED[0], BURST_SPEED[1])
        velocity[j] = Math.cos(angle) * side * speed
        velocity[j + 1] = up * speed
        velocity[j + 2] = Math.sin(angle) * side * speed
        life[i] = maxLife[i] = between(BURST_LIFE[0], BURST_LIFE[1])
      }
      active = true
    },

    update(dt) {
      if (!active) return
      let alive = false
      const drag = Math.exp(-BURST_DRAG * dt)
      for (let i = 0; i < BURST_MAX; i++) {
        if (life[i] <= 0) continue
        const j = i * 3
        life[i] -= dt
        if (life[i] <= 0) {
          colors[j] = colors[j + 1] = colors[j + 2] = 0
          continue
        }
        alive = true
        velocity[j] *= drag
        velocity[j + 1] = velocity[j + 1] * drag + BURST_GRAVITY * dt
        velocity[j + 2] *= drag
        positions[j] += velocity[j] * dt
        positions[j + 1] += velocity[j + 1] * dt
        positions[j + 2] += velocity[j + 2] * dt
        // 出た直後が一番明るく、だんだん薄れて消える
        const fade = life[i] / maxLife[i]
        const brightness = fade * fade
        colors[j] = BURST_COLOR.r * brightness
        colors[j + 1] = BURST_COLOR.g * brightness
        colors[j + 2] = BURST_COLOR.b * brightness
      }
      positionAttr.needsUpdate = true
      colorAttr.needsUpdate = true
      active = alive
    },

    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
