// 触ったときに飛ぶ粒子（B7）。展示物ごとに、素材に合った粒を出す。
//   壺：釉薬のかけらと金の粉が、回転盤の向きに渦を巻いて飛ぶ
//   像：大理石の白い粉がふわっと立つ（くしゃみのしぶきは像が自分で出す。画面の水滴は ui/LensSplash）
//   水槽：水面の近くから水しぶきが手前へ飛び出して落ち、霧が残る
//   名画：嵐の絵から稲妻の火花と、絵の具のしぶきが散る
//   恐竜：骨から砂ぼこりが振り落とされ、足元にも輪になって広がり、骨のかけらが跳ねる
//
// 同じ展示物を触るほど派手になる：粒の数・勢い・大きさが増え（ESCALATE_UNTIL 回目で最大）、
// FEVER_FROM 回目からは、どの展示物でも金とオレンジの火花（FEVER）が加わる。
//
// 粒は「光る粒（加算合成）」と「光らない粒（ほこり・かけら）」の2つの THREE.Points にまとめる（描画2回）。
// 数は最初に決めた上限から増えない。超えたら古い粒から使い回すので、連打してもメモリも負荷も増えない。
import * as THREE from 'three'
import type { ExhibitId, Rng } from '../contracts'
import { applyLightGlow, type GlowLook } from './lightGlow'

// ---- レシピの形 ------------------------------------------------------------------

/** 飛び方 */
type Spray =
  /** 上向きの円すい（cone は真上からの最大の傾き rad） */
  | { kind: 'fountain'; cone: number }
  /** 全方向 */
  | { kind: 'sphere' }
  /** 水平に輪になって広がる（lift は上向きの成分の最大 0〜1） */
  | { kind: 'ring'; lift: number }
  /** 輪に広がりながら、横向き（回転の向き）にも流れる */
  | { kind: 'swirl'; lift: number; spin: number }

/** 噴き出す場所。展示物の中心から決める */
type Anchor = 'center' | 'top' | 'floor'

interface Layer {
  /** true なら光る粒（加算合成）。false ならほこり・かけら（普通に重ねる） */
  readonly glow: boolean
  /** 1回に出す数 */
  readonly amount: number
  /** 色。粒ごとにこの中から選ぶ */
  readonly colors: readonly number[]
  /** 不透明度 */
  readonly alpha: number
  readonly anchor: Anchor
  /** 噴き出し口の広がり m。ring・swirl では輪の半径 */
  readonly spread: number
  readonly spray: Spray
  /** 部屋の中央（展示物の正面）へ寄せる量 m/s */
  readonly front: number
  /** 噴き出す速さ m/s */
  readonly speed: readonly [number, number]
  /** 寿命 s */
  readonly life: readonly [number, number]
  /** 大きさ（基準の何倍か） */
  readonly size: readonly [number, number]
  /** 重力 m/s²（負で落ちる、正で昇る） */
  readonly gravity: number
  /** 空気抵抗。大きいほど早く止まる */
  readonly drag: number
  /** チラチラ瞬く強さ 0〜1 */
  readonly flicker: number
  /** 出てから大きく膨らむ倍率（ほこりの雲用。1 = 変えない） */
  readonly bloom: number
}

// ---- 展示物ごとのレシピ ------------------------------------------------------------------

const RECIPES: Record<ExhibitId, readonly Layer[]> = {
  vase: [
    // 釉薬のかけら：白・藍・生成り。回転盤の勢いで渦を巻いて飛び、床へ落ちる
    {
      glow: false, amount: 56, colors: [0xf4efe4, 0x2a4f9e, 0x3d6cc4, 0xe9dcc0], alpha: 1,
      anchor: 'center', spread: 0.25, spray: { kind: 'swirl', lift: 0.8, spin: 1.6 }, front: 0.4,
      speed: [1.6, 3.2], life: [1.2, 1.9], size: [0.7, 1.3], gravity: -7, drag: 0.6, flicker: 0, bloom: 1,
    },
    // 金の粉：きらきら瞬きながら、ゆっくり舞い降りる
    {
      glow: true, amount: 170, colors: [0xffd36b, 0xffb53d, 0xfff1b8], alpha: 1,
      anchor: 'center', spread: 0.3, spray: { kind: 'swirl', lift: 1, spin: 1.2 }, front: 0.3,
      speed: [0.8, 2.2], life: [1.8, 3.0], size: [0.6, 1.3], gravity: -0.35, drag: 1.6, flicker: 0.9, bloom: 1,
    },
  ],
  statue: [
    // 大理石の粉：白くふわっと立って漂う
    {
      glow: false, amount: 40, colors: [0xfbf8f2, 0xebe6dc, 0xdcd6cc], alpha: 0.75,
      anchor: 'center', spread: 0.3, spray: { kind: 'fountain', cone: 1.0 }, front: 0.3,
      speed: [0.6, 1.4], life: [1.8, 2.8], size: [1.2, 2.2], gravity: 0.05, drag: 2.0, flicker: 0, bloom: 2.2,
    },
    // 光の粒：スポットの中で少しだけきらめく
    {
      glow: true, amount: 36, colors: [0xfff6e0, 0xe8f0ff], alpha: 0.9,
      anchor: 'center', spread: 0.3, spray: { kind: 'sphere' }, front: 0.4,
      speed: [0.8, 2.0], life: [1.0, 1.8], size: [0.3, 0.6], gravity: -0.3, drag: 2.2, flicker: 0.8, bloom: 1,
    },
  ],
  aquarium: [
    // 水しぶき：水面の近くから、手前と上へ勢いよく飛び出し、重力で落ちる
    {
      glow: true, amount: 130, colors: [0xbfeaff, 0x8fd4ff, 0xffffff], alpha: 1,
      anchor: 'top', spread: 0.4, spray: { kind: 'fountain', cone: 0.9 }, front: 1.8,
      speed: [2.0, 3.8], life: [0.9, 1.5], size: [0.4, 0.9], gravity: -9.8, drag: 0.3, flicker: 0.4, bloom: 1,
    },
    // 水のつぶ：光らない青白い粒。明るい所でも見える
    {
      glow: false, amount: 50, colors: [0xe8f7ff, 0x9fd8f5, 0x5fb4e0], alpha: 0.9,
      anchor: 'top', spread: 0.4, spray: { kind: 'fountain', cone: 0.8 }, front: 1.5,
      speed: [1.8, 3.4], life: [0.9, 1.4], size: [0.5, 1.0], gravity: -9.8, drag: 0.3, flicker: 0, bloom: 1,
    },
    // 霧：しぶきのあとに白く残る
    {
      glow: false, amount: 30, colors: [0xdff3ff, 0xc4e6f7], alpha: 0.3,
      anchor: 'top', spread: 0.5, spray: { kind: 'fountain', cone: 1.2 }, front: 0.6,
      speed: [0.4, 1.1], life: [1.6, 2.6], size: [1.5, 2.6], gravity: 0.08, drag: 1.6, flicker: 0, bloom: 2.0,
    },
  ],
  painting: [
    // 稲妻の火花：青白く鋭く散って、すぐ消える
    {
      glow: true, amount: 140, colors: [0x9ffcff, 0xffffff, 0x7fb8ff, 0xd58cff], alpha: 1,
      anchor: 'center', spread: 0.5, spray: { kind: 'sphere' }, front: 2.2,
      speed: [2.4, 5.4], life: [0.35, 0.9], size: [0.4, 0.9], gravity: -2.5, drag: 3.2, flicker: 1, bloom: 1,
    },
    // 絵の具のしぶき：絵の色（海・空・草・屋根）が手前へ飛び出して落ちる。明るい絵の上でも見える
    {
      glow: false, amount: 80, colors: [0x2f7fd0, 0x55c0e8, 0xffffff, 0x5d9d4a, 0xe8743b, 0xf3d26b], alpha: 1,
      anchor: 'center', spread: 0.6, spray: { kind: 'sphere' }, front: 2.6,
      speed: [1.0, 2.4], life: [1.0, 1.6], size: [0.9, 1.6], gravity: -6, drag: 0.8, flicker: 0, bloom: 1,
    },
    // 嵐の粒：紫がかった光が、絵の前にしばらく漂う
    {
      glow: true, amount: 40, colors: [0x8a5cff, 0xff3f8f, 0x5a8cff], alpha: 0.7,
      anchor: 'center', spread: 0.7, spray: { kind: 'sphere' }, front: 0.8,
      speed: [0.3, 0.9], life: [1.8, 2.8], size: [0.7, 1.2], gravity: 0.1, drag: 1.4, flicker: 0.6, bloom: 1,
    },
  ],
  dino: [
    // 骨から振り落とされる砂ぼこり：骨全体からもうもうと舞って、ゆっくり沈む
    {
      glow: false, amount: 130, colors: [0xd8c4a0, 0xc8b08a, 0xe6d8bc], alpha: 0.32,
      anchor: 'center', spread: 1.0, spray: { kind: 'sphere' }, front: 0.5,
      speed: [0.4, 1.4], life: [2.2, 3.2], size: [2.4, 4.0], gravity: -0.15, drag: 1.6, flicker: 0, bloom: 2.0,
    },
    // 足元の砂ぼこり：輪になって広がり、昇る
    {
      glow: false, amount: 40, colors: [0xe6d2ad, 0xd4bb92, 0xf2e5c8], alpha: 0.7,
      anchor: 'floor', spread: 1.1, spray: { kind: 'ring', lift: 0.35 }, front: 0.2,
      speed: [1.2, 2.6], life: [2.0, 3.2], size: [1.6, 3.0], gravity: 0.15, drag: 2.0, flicker: 0, bloom: 2.4,
    },
    // 骨のかけら：骨から跳ね飛んで床へ落ちる
    {
      glow: false, amount: 44, colors: [0xefe2c4, 0xc9ad84, 0xdcc7a0], alpha: 1,
      anchor: 'center', spread: 1.2, spray: { kind: 'fountain', cone: 1.1 }, front: 0.8,
      speed: [1.6, 3.2], life: [1.0, 1.6], size: [0.5, 1.0], gravity: -9.8, drag: 0.3, flicker: 0, bloom: 1,
    },
  ],
}

/** 何度も触ったときに足す火花。どの展示物でも同じ。数は回数で増える（FEVER_AMOUNT） */
const FEVER: Layer = {
  glow: true, amount: 0, colors: [0xffe08a, 0xffb347, 0xff7a2e, 0xfff4d6], alpha: 1,
  anchor: 'center', spread: 0.35, spray: { kind: 'sphere' }, front: 1.6,
  speed: [2.6, 5.2], life: [0.5, 1.1], size: [0.4, 0.9], gravity: -3, drag: 2.4, flicker: 0.8, bloom: 1,
}

// ---- 回数で派手にする ------------------------------------------------------------------

/** この回数で最大になる（audio.ts の MAX_ESCALATION と揃える） */
const ESCALATE_UNTIL = 5
/** 最大のときの倍率。1回目は全部 1 */
const ESCALATE_MAX = { amount: 2.2, speed: 1.5, size: 1.35 }
/** 何回目から火花（FEVER）を足すか */
const FEVER_FROM = 3
/** 火花の数（FEVER_FROM 回目〜最大） */
const FEVER_AMOUNT: readonly [number, number] = [50, 130]

/** 粒を出すときの倍率 */
interface Boost {
  amount: number
  speed: number
  size: number
}

// ---- 共通の値 ------------------------------------------------------------------

/** 光る粒の上限（いちばん派手な壺の5回目＋火花が入る数） */
const GLOW_MAX = 1000
/** ほこり・かけらの上限 */
const SOLID_MAX = 700
/** 粒の大きさの基準 m（レシピの size はこの何倍か） */
const BASE_SIZE = 0.12
/** 床から噴き出すときの高さ m */
const FLOOR_Y = 0.15
/** 'top' の高さ ≒ 中心の高さの何倍か（展示物は床に置いてあるので、2倍が上端。寄ったカメラに入るよう少し下げる） */
const TOP_FROM_CENTER = 1.5
/** 部屋の中央。展示物の正面はおおむねこちらを向いている */
const ROOM_CENTER = new THREE.Vector3(0, 0, 0)
/** 出てから最大の明るさになるまで s（ぱっと出るが、いきなり点かない） */
const FADE_IN_SEC = 0.06

/** 光る粒の光り方。スポットの中で一段明るく */
const GLOW_LOOK: GlowLook = { brighten: 2.2, alphaOutside: 1, alphaInside: 1, grow: 0.6, twinkle: 0.5 }
/** ほこり・かけらの光り方。光の中で少し明るく見える程度 */
const SOLID_LOOK: GlowLook = { brighten: 1.6, alphaOutside: 1, alphaInside: 1, grow: 0.2, twinkle: 0 }

// ---- 粒の入れ物 ------------------------------------------------------------------

/** 1つの THREE.Points と、その粒の状態 */
interface Pool {
  readonly points: THREE.Points
  spawn(origin: THREE.Vector3, front: THREE.Vector3, layer: Layer, boost: Boost): void
  update(dt: number, elapsed: number): void
  dispose(): void
}

function createPool(rng: Rng, map: THREE.Texture, max: number, glow: boolean): Pool {
  const between = (a: number, b: number) => a + rng.next() * (b - a)
  const pick = <T>(list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(rng.next() * list.length))]

  const positions = new Float32Array(max * 3)
  const colors = new Float32Array(max * 4) // 不透明度 0 = 見えない
  const sizes = new Float32Array(max)
  const velocity = new Float32Array(max * 3)
  const base = new Float32Array(max * 4) // 粒の元の色と不透明度
  const baseSize = new Float32Array(max)
  const gravity = new Float32Array(max)
  const drag = new Float32Array(max)
  const flicker = new Float32Array(max)
  const bloom = new Float32Array(max)
  const life = new Float32Array(max) // 残り寿命。0 以下は止まっている粒
  const maxLife = new Float32Array(max)
  const phase = new Float32Array(max)
  for (let i = 0; i < max; i++) phase[i] = rng.next()
  /** 次に使う粒の番号。一周したら古い粒を上書きする */
  let cursor = 0
  /** 動いている粒があるか。無ければ update を丸ごと飛ばす */
  let active = false

  const geometry = new THREE.BufferGeometry()
  const positionAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage)
  const colorAttr = new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage)
  const sizeAttr = new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', positionAttr)
  geometry.setAttribute('color', colorAttr)
  geometry.setAttribute('aSize', sizeAttr)
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
  const material = new THREE.PointsMaterial({
    size: BASE_SIZE,
    map,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    // 光る粒は加算合成で、重なるほど明るくなる
    blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
  })
  const look = applyLightGlow(material, glow ? GLOW_LOOK : SOLID_LOOK, glow ? 'burst-glow' : 'burst-solid', {
    perParticleSize: true,
  })
  const points = new THREE.Points(geometry, material)
  points.name = glow ? 'burst-glow' : 'burst-solid'
  points.frustumCulled = false

  const dir = new THREE.Vector3()
  const color = new THREE.Color()

  return {
    points,

    spawn(origin, front, layer, boost) {
      const n = Math.min(Math.round(layer.amount * boost.amount), max)
      for (let k = 0; k < n; k++) {
        const i = cursor
        cursor = (cursor + 1) % max
        const j = i * 3
        const s = layer.spray
        const angle = rng.next() * Math.PI * 2
        const ring = s.kind === 'ring' || s.kind === 'swirl'
        // 噴き出す位置：輪の飛び方は輪の上、それ以外は箱の中
        if (ring) {
          const r = layer.spread * between(0.3, 1)
          positions[j] = origin.x + Math.cos(angle) * r
          positions[j + 1] = origin.y + between(-0.05, 0.05)
          positions[j + 2] = origin.z + Math.sin(angle) * r
        } else {
          positions[j] = origin.x + between(-layer.spread, layer.spread)
          positions[j + 1] = origin.y + between(-layer.spread, layer.spread) * 0.5
          positions[j + 2] = origin.z + between(-layer.spread, layer.spread)
        }
        // 向き
        if (s.kind === 'fountain') {
          const tilt = Math.sqrt(rng.next()) * s.cone
          dir.set(Math.cos(angle) * Math.sin(tilt), Math.cos(tilt), Math.sin(angle) * Math.sin(tilt))
        } else if (s.kind === 'sphere') {
          const y = between(-1, 1)
          const side = Math.sqrt(1 - y * y)
          dir.set(Math.cos(angle) * side, y, Math.sin(angle) * side)
        } else {
          const y = between(0, s.lift)
          const side = Math.sqrt(1 - y * y)
          dir.set(Math.cos(angle) * side, y, Math.sin(angle) * side)
          // 渦：輪の接線の向きに流す
          if (s.kind === 'swirl') {
            dir.x -= Math.sin(angle) * s.spin
            dir.z += Math.cos(angle) * s.spin
          }
          dir.normalize()
        }
        const speed = between(layer.speed[0], layer.speed[1]) * boost.speed
        velocity[j] = dir.x * speed + front.x * layer.front
        velocity[j + 1] = dir.y * speed
        velocity[j + 2] = dir.z * speed + front.z * layer.front

        // 色の数値は表示の色空間（sRGB）。setHex が描画用（リニア）に直すので、ここで重ねて直さない
        color.setHex(pick(layer.colors))
        const c = i * 4
        base[c] = color.r
        base[c + 1] = color.g
        base[c + 2] = color.b
        base[c + 3] = layer.alpha
        baseSize[i] = between(layer.size[0], layer.size[1]) * boost.size
        gravity[i] = layer.gravity
        drag[i] = layer.drag
        flicker[i] = layer.flicker
        bloom[i] = layer.bloom
        life[i] = maxLife[i] = between(layer.life[0], layer.life[1])
      }
      active = true
    },

    update(dt, elapsed) {
      look.setTime(elapsed)
      if (!active) return
      let alive = false
      for (let i = 0; i < max; i++) {
        if (life[i] <= 0) continue
        const j = i * 3
        const c = i * 4
        life[i] -= dt
        if (life[i] <= 0) {
          colors[c + 3] = 0
          sizes[i] = 0
          continue
        }
        alive = true
        const d = Math.exp(-drag[i] * dt)
        velocity[j] *= d
        velocity[j + 1] = velocity[j + 1] * d + gravity[i] * dt
        velocity[j + 2] *= d
        positions[j] += velocity[j] * dt
        positions[j + 1] += velocity[j + 1] * dt
        positions[j + 2] += velocity[j + 2] * dt
        // 落ちる粒は床で止める（床に散らばって消える）
        if (positions[j + 1] < 0.02) {
          positions[j + 1] = 0.02
          velocity[j] *= 0.4
          velocity[j + 1] = 0
          velocity[j + 2] *= 0.4
        }

        const age = maxLife[i] - life[i]
        const left = life[i] / maxLife[i]
        // ぱっと出て、だんだん薄れて消える
        let a = Math.min(1, age / FADE_IN_SEC) * left * (2 - left)
        if (flicker[i] > 0) {
          const f = 0.5 + 0.5 * Math.sin(age * 38 + phase[i] * 40)
          a *= 1 - flicker[i] * (1 - f * f)
        }
        colors[c] = base[c]
        colors[c + 1] = base[c + 1]
        colors[c + 2] = base[c + 2]
        colors[c + 3] = base[c + 3] * a
        sizes[i] = baseSize[i] * (1 + (bloom[i] - 1) * (1 - left))
      }
      positionAttr.needsUpdate = true
      colorAttr.needsUpdate = true
      sizeAttr.needsUpdate = true
      active = alive
    },

    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}

// ---- まとめ ------------------------------------------------------------------

export interface Bursts {
  /** 光る粒と、ほこり・かけら。両方 scene に足す */
  readonly objects: readonly THREE.Object3D[]
  /** center（展示物の中心、ワールド座標）から、その展示物の粒を噴き出す。count（その展示物を触った回数）が多いほど派手 */
  emit(id: ExhibitId, center: THREE.Vector3, count: number): void
  update(dt: number, elapsed: number): void
  dispose(): void
}

export function createBursts(rng: Rng, map: THREE.Texture): Bursts {
  const glowPool = createPool(rng, map, GLOW_MAX, true)
  const solidPool = createPool(rng, map, SOLID_MAX, false)
  const origin = new THREE.Vector3()
  const front = new THREE.Vector3()
  const boost: Boost = { amount: 1, speed: 1, size: 1 }
  const one: Boost = { amount: 1, speed: 1, size: 1 }
  const fever: { -readonly [K in keyof Layer]: Layer[K] } = { ...FEVER }

  return {
    objects: [solidPool.points, glowPool.points],

    emit(id, center, count) {
      // 1回目 0 〜 ESCALATE_UNTIL 回目 1
      const steps = Number.isFinite(count) ? Math.max(1, count) : 1
      const level = Math.min(1, (steps - 1) / (ESCALATE_UNTIL - 1))
      boost.amount = 1 + (ESCALATE_MAX.amount - 1) * level
      boost.speed = 1 + (ESCALATE_MAX.speed - 1) * level
      boost.size = 1 + (ESCALATE_MAX.size - 1) * level

      // 正面 = 部屋の中央の向き（水平）
      front.subVectors(ROOM_CENTER, center).setY(0)
      if (front.lengthSq() > 1e-6) front.normalize()
      for (const layer of RECIPES[id]) {
        origin.copy(center)
        if (layer.anchor === 'top') origin.y = center.y * TOP_FROM_CENTER
        else if (layer.anchor === 'floor') origin.y = FLOOR_Y
        ;(layer.glow ? glowPool : solidPool).spawn(origin, front, layer, boost)
      }

      if (steps >= FEVER_FROM) {
        const t = Math.min(1, (steps - FEVER_FROM) / Math.max(1, ESCALATE_UNTIL - FEVER_FROM))
        fever.amount = Math.round(FEVER_AMOUNT[0] + (FEVER_AMOUNT[1] - FEVER_AMOUNT[0]) * t)
        glowPool.spawn(origin.copy(center), front, fever, one)
      }
    },

    update(dt, elapsed) {
      glowPool.update(dt, elapsed)
      solidPool.update(dt, elapsed)
    },

    dispose() {
      glowPool.dispose()
      solidPool.dispose()
    },
  }
}
