// 像（C2）。台座の上の大理石の胸像（月桂冠つき）。
// - 触るたびにくしゃみ：吸い込む（予備動作）→ ハックション（本動作・飛沫）→ ぐらぐら戻る（余韻）
// - 2回目以降：瞳と首が客（カメラ）を追う
// - 回数が増えるほど怒る：眉が吊り上がる → 顔が赤くなる → 震える → 耳から湯気・目が赤く光る
// - SHATTER_AT 回目以降：膨らんで震えたあと、くしゃみで木っ端みじん。破片は床で跳ね、
//   しばらくすると（呼び込みに戻ったときはすぐ）巻き戻るように元の姿へ戻る
// - 待機中も止まらない：呼吸と瞬き
// 外側は contracts.ts の Exhibit。触った回数はゲーム側（game.touch）が数えて count で渡す。
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Exhibit, ExhibitContext, Rng } from '../contracts'

// ---- 寸法（m） ----------------------------------------------------------------

const PEDESTAL_TOP = 1.17
/** 台座の天板の半幅（破片が乗る範囲） */
const PEDESTAL_HALF = 0.425
/** 胸像の大きさ。台座に対して堂々と見えるよう一回り大きく */
const BUST_SCALE = 1.2
/** 胸像の原点から首の付け根まで（胸像ローカル） */
const NECK_Y = 0.55
/** 首の付け根から頭の中心まで */
const HEAD_OFFSET = 0.13

// ---- 段取り（s） -------------------------------------------------------------------

/** 吸い込む */
const INHALE = 0.55
/** 木っ端みじんの前の吸い込み（膨らんで震える） */
const SHATTER_INHALE = 1.1
/** ハックション */
const BURST = 0.18
/** ぐらぐら戻る */
const SETTLE = 0.9
/** 砕けてから戻り始めるまで */
const REASSEMBLE_AFTER = 5
/** 巻き戻りにかかる時間 */
const REWIND = 1.0

/** 何回目で怒りが最大になるか（1回目は平常） */
const MAX_ANGER_AT = 5
/** 何回目から木っ端みじんになるか */
const SHATTER_AT = 6

/** 粒子の上限（飛沫・湯気・粉塵で共用） */
const MAX_PARTICLES = 480
/** 破片の数（InstancedMesh なので1ドローコール） */
const FRAGMENTS = 70
const GRAVITY = 9.8
/** 破片が散らばる範囲の半径（部屋の壁や他の展示物まで飛ばない） */
const SCATTER_RADIUS = 2.5

/**
 * 共有の rng から種を1つだけもらい、像専用の乱数を作る（mulberry32）。
 * 瞬きや湯気は時間で乱数を使うので、共有の rng を直接使うと他の並びがずれる。
 */
function forkRng(rng: Rng): () => number {
  let s = Math.floor(rng.next() * 0x100000000) >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---- 髪の形 -----------------------------------------------------------------------

/** 頭蓋の半径と潰し方（頭ローカル） */
const SKULL_R = 0.15
const SKULL_SQUASH = new THREE.Vector3(0.88, 1.08, 0.95)
/** 巻き毛1つの角度の大きさ（rad）。頭の上で約 3.7cm（ダビデ像のように大ぶり） */
const CURL_CELL = 0.24
/** 巻き毛の盛り上がり（m） */
const CURL_HEIGHT = 0.01
const CURL_ROW_STEP = CURL_CELL * 0.87

/** 生え際の高さ（方向ベクトルの y）。額は高め、耳の上は耳を避け、後ろは首の近くまで */
function hairlineY(azimuth: number): number {
  return 0.19 + 0.45 * Math.cos(azimuth) - 0.09 * Math.cos(azimuth * 2)
}

/** 方向 dir（頭ローカル、長さ1、潰す前）での髪の表面の半径 */
function hairRadiusAt(dir: THREE.Vector3): number {
  const azimuth = Math.atan2(dir.x, dir.z) // 0 が正面
  const line = hairlineY(azimuth)
  const mask = THREE.MathUtils.smoothstep(dir.y, line - 0.07, line + 0.1)
  if (mask <= 0) return SKULL_R - 0.004 // 生え際より下は頭の中に沈める

  // 蜂の巣状に並べた巻き毛それぞれの盛り上がりを計算し、いちばん高いものを取る。
  // （いちばん近い1つだけで決めると、境目で渦の向き・大きさが切り替わって段差になる）
  const theta = Math.acos(THREE.MathUtils.clamp(dir.y, -1, 1)) // 頭頂からの角度
  const phi = azimuth
  const row0 = Math.round(theta / CURL_ROW_STEP)
  let height = 0
  for (let row = Math.max(0, row0 - 1); row <= row0 + 1; row++) {
    const rowTheta = row * CURL_ROW_STEP
    const n = Math.max(1, Math.round((2 * Math.PI * Math.sin(rowTheta)) / CURL_CELL))
    const offset = row % 2 === 0 ? 0 : 0.5
    const k = Math.round((phi / (2 * Math.PI)) * n - offset)
    for (let kk = k - 1; kk <= k + 1; kk++) {
      const centerPhi = ((kk + offset) * 2 * Math.PI) / n
      let dPhi = phi - centerPhi
      dPhi -= Math.round(dPhi / (2 * Math.PI)) * 2 * Math.PI
      const dx = dPhi * Math.sin((theta + rowTheta) / 2)
      const dy = theta - rowTheta
      const q = Math.hypot(dx, dy) / (CURL_CELL * 0.62)
      if (q >= 1) continue
      const id = row * 997 + (((kk % n) + n) % n)
      // 丸い山に渦巻きの溝を刻む。渦の向きは巻き毛ごとに交互、中心では溝を薄く（向きが定まらないため）
      const dome = (1 - q * q) ** 1.5 // 縁はなだらかに谷へ下りる
      const swirl = id % 2 === 0 ? 1 : -1
      const groove = 1 - 0.22 * Math.min(1, q * 4) * (0.5 + 0.5 * Math.sin(swirl * Math.atan2(dy, dx) + q * 7))
      const jitter = 0.85 + 0.3 * (Math.sin(id * 12.9898) * 0.5 + 0.5)
      height = Math.max(height, dome * groove * jitter)
    }
  }
  return THREE.MathUtils.lerp(SKULL_R - 0.004, SKULL_R + 0.005 + CURL_HEIGHT * height, mask)
}

// ---- 手続きテクスチャ ---------------------------------------------------------------

/** 大理石：白地に灰の筋、細かい斑点、下側ほど煤けた汚れ */
function createMarbleTextures(rand: () => number) {
  const size = 1024
  const color = document.createElement('canvas')
  color.width = color.height = size
  const c = color.getContext('2d')!
  const rough = document.createElement('canvas')
  rough.width = rough.height = size
  const r = rough.getContext('2d')!

  c.fillStyle = '#ece6da'
  c.fillRect(0, 0, size, size)
  r.fillStyle = '#6a6a6a'
  r.fillRect(0, 0, size, size)

  // 斑点
  for (let i = 0; i < 9000; i++) {
    const x = rand() * size
    const y = rand() * size
    const rad = 0.6 + rand() * 2.2
    c.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(90,80,70,0.05)'
    c.beginPath()
    c.arc(x, y, rad, 0, Math.PI * 2)
    c.fill()
    const v = Math.floor(80 + rand() * 70)
    r.fillStyle = `rgb(${v},${v},${v})`
    r.fillRect(x, y, rad * 2, rad * 2)
  }

  // 筋（うねる折れ線を太細2回重ねる）
  for (let i = 0; i < 14; i++) {
    let x = rand() * size
    let y = rand() * size
    let a = rand() * Math.PI * 2
    const pts: [number, number][] = [[x, y]]
    for (let s = 0; s < 40; s++) {
      a += (rand() - 0.5) * 0.5
      x += Math.cos(a) * 18
      y += Math.sin(a) * 18
      pts.push([x, y])
    }
    for (const [w, alpha] of [
      [5, 0.06],
      [1.4, 0.28],
    ] as const) {
      c.strokeStyle = `rgba(110,104,98,${alpha})`
      c.lineWidth = w
      c.beginPath()
      c.moveTo(pts[0][0], pts[0][1])
      for (const [px, py] of pts) c.lineTo(px, py)
      c.stroke()
    }
  }

  // 経年の煤け（下側が暗い）
  const grime = c.createLinearGradient(0, 0, 0, size)
  grime.addColorStop(0, 'rgba(60,50,40,0)')
  grime.addColorStop(0.7, 'rgba(60,50,40,0.06)')
  grime.addColorStop(1, 'rgba(60,50,40,0.18)')
  c.fillStyle = grime
  c.fillRect(0, 0, size, size)

  const map = new THREE.CanvasTexture(color)
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  const roughnessMap = new THREE.CanvasTexture(rough)
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping
  return { map, roughnessMap }
}

/** 台座の銘板。真鍮の地に明朝で彫った文字 */
function createPlateTexture(): THREE.CanvasTexture {
  const w = 1024
  const h = 288
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const c = canvas.getContext('2d')!
  const g = c.createLinearGradient(0, 0, w, h)
  g.addColorStop(0, '#8c6a2c')
  g.addColorStop(0.5, '#c39a4a')
  g.addColorStop(1, '#7d5d24')
  c.fillStyle = g
  c.fillRect(0, 0, w, h)
  c.strokeStyle = 'rgba(40,25,5,0.7)'
  c.lineWidth = 8
  c.strokeRect(18, 18, w - 36, h - 36)

  const mincho = '"Yu Mincho", "YuMincho", "Hiragino Mincho ProN", "Noto Serif JP", serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  // 彫り込み風：明るい縁を少しずらして重ねる
  const engrave = (text: string, y: number, px: number) => {
    c.font = `600 ${px}px ${mincho}`
    c.fillStyle = 'rgba(255,235,180,0.35)'
    c.fillText(text, w / 2 + 2, y + 2)
    c.fillStyle = '#2a1a06'
    c.fillText(text, w / 2, y)
  }
  engrave('胸像《沈黙の賢者》', h * 0.4, 84)
  engrave('お手を触れないでください', h * 0.74, 46)

  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

/** 粒子用のぼかした丸 */
function createDotTexture(): THREE.CanvasTexture {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')!
  const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.4, 'rgba(255,255,255,0.6)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  c.fillStyle = g
  c.fillRect(0, 0, size, size)
  return new THREE.CanvasTexture(canvas)
}

// ---- 本体 ---------------------------------------------------------------------------

type Phase = 'intact' | 'shattered' | 'rewinding'

export function createStatueExhibit(ctx: ExhibitContext): Exhibit {
  const rand = forkRng(ctx.rng)
  const root = new THREE.Group()
  root.name = 'exhibit-statue'

  const disposables: { dispose: () => void }[] = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }
  const rbox = (w: number, h: number, d: number, radius = 0.02) =>
    track(new RoundedBoxGeometry(w, h, d, 2, radius))
  const add = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
  ) => {
    const m = new THREE.Mesh(geometry, material)
    m.position.set(x, y, z)
    parent.add(m)
    return m
  }

  // ---- 質感 ----
  const marbleTex = createMarbleTextures(rand)
  track(marbleTex.map)
  track(marbleTex.roughnessMap)
  /** 胸像。怒ると emissive で赤くなる */
  const bustMat = track(
    new THREE.MeshStandardMaterial({
      map: marbleTex.map,
      roughnessMap: marbleTex.roughnessMap,
      roughness: 0.42,
      emissive: new THREE.Color(0xff2a10),
      emissiveIntensity: 0,
    }),
  )
  const pedestalMat = track(
    new THREE.MeshStandardMaterial({
      map: marbleTex.map,
      roughnessMap: marbleTex.roughnessMap,
      color: 0xcfc6b6,
      roughness: 0.6,
    }),
  )
  const panelMat = track(
    new THREE.MeshStandardMaterial({
      map: marbleTex.map,
      color: 0x9e9486,
      roughness: 0.7,
    }),
  )
  const goldMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd1a54a,
      roughness: 0.32,
      metalness: 0.55,
      emissive: new THREE.Color(0x3a2400),
      emissiveIntensity: 0.4,
    }),
  )
  /** 瞳。怒りが最大になると赤く光る */
  const pupilMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2a2520,
      roughness: 0.3,
      emissive: new THREE.Color(0xff1a00),
      emissiveIntensity: 0,
    }),
  )
  const mouthMat = track(new THREE.MeshStandardMaterial({ color: 0x4a3a32, roughness: 0.8 }))
  const plateTex = track(createPlateTexture())
  const plateMat = track(
    new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4, metalness: 0.6 }),
  )

  // ---- 台座（段の縁取り・金の帯・前の飾り板） ----
  const pedestal = new THREE.Group()
  pedestal.name = 'statue-pedestal'
  root.add(pedestal)
  add(pedestal, rbox(0.95, 0.12, 0.95, 0.03), pedestalMat, 0, 0.06, 0)
  add(pedestal, rbox(0.82, 0.06, 0.82, 0.02), pedestalMat, 0, 0.15, 0)
  add(pedestal, rbox(0.7, 0.83, 0.7, 0.02), pedestalMat, 0, 0.18 + 0.83 / 2, 0)
  add(pedestal, rbox(0.78, 0.06, 0.78, 0.02), pedestalMat, 0, 1.04, 0)
  add(pedestal, rbox(0.73, 0.025, 0.73, 0.008), goldMat, 0, 0.99, 0)
  add(pedestal, rbox(0.9, 0.1, 0.9, 0.03), pedestalMat, 0, PEDESTAL_TOP - 0.05, 0)
  add(pedestal, rbox(0.5, 0.62, 0.02, 0.008), panelMat, 0, 0.58, 0.35)
  add(pedestal, track(new THREE.PlaneGeometry(0.46, 0.13)), plateMat, 0, 0.79, 0.362)

  // ---- 胸像（原点は台座の天板） ----
  const bust = new THREE.Group()
  bust.name = 'statue-bust'
  bust.position.y = PEDESTAL_TOP
  bust.scale.setScalar(BUST_SCALE)
  root.add(bust)

  // 台座との間の礎盤（金の縁つき）
  add(bust, track(new THREE.CylinderGeometry(0.16, 0.2, 0.1, 48)), bustMat, 0, 0.05, 0)
  const ringGeo = track(new THREE.TorusGeometry(0.2, 0.01, 12, 48))
  ringGeo.rotateX(Math.PI / 2)
  add(bust, ringGeo, goldMat, 0, 0.005, 0)

  // 胴：回転体を横長・薄めに潰し、衣のひだを刻む
  const torsoGeo = track(
    new THREE.LatheGeometry(
      [
        [0, 0],
        [0.2, 0],
        [0.22, 0.05],
        [0.24, 0.14],
        [0.33, 0.24],
        [0.36, 0.3],
        [0.3, 0.36],
        [0.16, 0.4],
        [0.085, 0.43],
        [0.08, 0.5],
        [0, 0.5],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      96,
    ),
  )
  torsoGeo.scale(1.15, 1, 0.62)
  {
    // ひだ：角度方向の波を、下ほど深く刻む（首まわりは滑らか）
    const pos = torsoGeo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      const radial = Math.hypot(x, z)
      if (radial < 1e-4) continue
      const angle = Math.atan2(z, x)
      const depth = Math.max(0, 1 - y / 0.4)
      const fold = (Math.sin(angle * 11 + y * 7) * 0.7 + Math.sin(angle * 23 - y * 4) * 0.3) * 0.014 * depth
      pos.setXYZ(i, x + (x / radial) * fold, y, z + (z / radial) * fold)
    }
    torsoGeo.computeVertexNormals()
  }
  add(bust, torsoGeo, bustMat, 0, 0.1, 0)
  // 斜めにかかる帯（トーガの襷）
  const sashGeo = track(new THREE.TorusGeometry(0.27, 0.022, 12, 64, Math.PI * 0.9))
  sashGeo.scale(1.15, 1, 0.66)
  const sash = add(bust, sashGeo, bustMat, 0, 0.28, 0)
  sash.rotation.set(Math.PI / 2, 0.55, 0.2)

  // 首の付け根で回る（視線・くしゃみ・震え）
  const neck = new THREE.Group()
  neck.position.y = NECK_Y
  neck.rotation.order = 'YXZ'
  bust.add(neck)

  const head = new THREE.Group()
  head.position.y = HEAD_OFFSET
  neck.add(head)

  const skullGeo = track(new THREE.SphereGeometry(SKULL_R, 64, 40))
  skullGeo.scale(SKULL_SQUASH.x, SKULL_SQUASH.y, SKULL_SQUASH.z)
  const skull = add(head, skullGeo, bustMat)

  // 髪：1枚の面に巻き毛を彫る（玉を貼らない）。
  // 巻き毛は蜂の巣状に並べた小さな渦の盛り上がり。生え際より下は頭の中へ沈めて継ぎ目を消す
  const hairGeo = track(new THREE.SphereGeometry(1, 256, 128, 0, Math.PI * 2, 0, Math.PI * 0.72))
  hairGeo.rotateY(-Math.PI / 2) // 球の継ぎ目を後頭部へ回す
  {
    const pos = hairGeo.attributes.position
    const dir = new THREE.Vector3()
    for (let i = 0; i < pos.count; i++) {
      dir.fromBufferAttribute(pos, i).normalize()
      pos.setXYZ(i, ...dir.multiplyScalar(hairRadiusAt(dir)).toArray())
    }
    hairGeo.scale(SKULL_SQUASH.x, SKULL_SQUASH.y, SKULL_SQUASH.z) // 頭蓋と同じ潰し方
    hairGeo.computeVertexNormals()
  }
  add(head, hairGeo, bustMat)
  const dummy = new THREE.Object3D()

  // 月桂冠：金の葉を額から後ろへ2列。正面は開ける
  const leafGeo = track(new THREE.SphereGeometry(1, 12, 8))
  leafGeo.scale(0.042, 0.011, 0.019)
  const leafCount = 34
  const laurel = track(new THREE.InstancedMesh(leafGeo, goldMat, leafCount))
  for (let i = 0; i < leafCount; i++) {
    const side = i % 2 === 0 ? 1 : -1
    const k = Math.floor(i / 2) / (leafCount / 2 - 1) // 0..1 で額の脇から後頭部へ
    const a = side * (0.45 + k * (Math.PI - 0.5)) // 正面（a=0）を避ける
    // 髪（無ければ頭）の表面のすぐ外に載せる
    const leafDir = new THREE.Vector3(Math.sin(a), 0.43 + Math.sin(k * Math.PI) * 0.08, Math.cos(a)).normalize()
    dummy.position.copy(leafDir.multiplyScalar(Math.max(SKULL_R, hairRadiusAt(leafDir)) + 0.006))
    dummy.position.multiply(SKULL_SQUASH)
    dummy.rotation.set(0, a + Math.PI / 2, 0, 'YXZ')
    dummy.rotateZ(side * (0.45 + (i % 4 < 2 ? 0.25 : -0.1)))
    dummy.rotateX(0.35)
    dummy.scale.setScalar(1)
    dummy.updateMatrix()
    laurel.setMatrixAt(i, dummy.matrix)
  }
  head.add(laurel)

  // 耳（湯気はここから出る）
  const earGeo = track(new THREE.SphereGeometry(0.035, 24, 16))
  earGeo.scale(0.35, 1, 0.7)
  const ears = [-1, 1].map((side) => add(head, earGeo, bustMat, side * 0.132, 0, -0.005))

  // 鼻：先が前を向く円錐
  const noseGeo = track(new THREE.ConeGeometry(0.026, 0.075, 24))
  noseGeo.rotateX(Math.PI / 2)
  noseGeo.scale(0.8, 1, 1)
  const nose = add(head, noseGeo, bustMat, 0, -0.005, 0.152)

  // 目：白目の玉ごと回すと瞳が動く
  const eyeballGeo = track(new THREE.SphereGeometry(0.027, 32, 16))
  const pupilGeo = track(new THREE.SphereGeometry(0.012, 16, 12))
  pupilGeo.scale(1, 1, 0.5)
  const eyes = [-1, 1].map((side) => {
    const eye = new THREE.Group()
    eye.position.set(side * 0.052, 0.025, 0.112)
    head.add(eye)
    add(eye, eyeballGeo, bustMat)
    add(eye, pupilGeo, pupilMat, 0, 0, 0.022)
    return eye
  })

  // 眉と口
  const browGeo = rbox(0.066, 0.016, 0.024, 0.006)
  const brows = [-1, 1].map((side) => add(head, browGeo, bustMat, side * 0.052, 0.062, 0.125))
  const mouth = add(head, rbox(0.054, 0.009, 0.012, 0.003), mouthMat, 0, -0.068, 0.128)

  // ---- 粒子（飛沫・湯気・粉塵）。root のローカル座標で動かす ----
  const pPos = new Float32Array(MAX_PARTICLES * 3)
  const pCol = new Float32Array(MAX_PARTICLES * 3)
  const pVel = new Float32Array(MAX_PARTICLES * 3)
  const pBase = new Float32Array(MAX_PARTICLES * 3)
  const pLife = new Float32Array(MAX_PARTICLES)
  const pMaxLife = new Float32Array(MAX_PARTICLES).fill(1)
  const pBuoyancy = new Float32Array(MAX_PARTICLES)
  let pNext = 0
  const particleGeo = track(new THREE.BufferGeometry())
  particleGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3))
  particleGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3))
  // 中身は毎フレーム動くので、境界は像の周りに固定する（寄り・粉の位置計算をぶらさない）
  const fixedBox = new THREE.Box3(
    new THREE.Vector3(-0.5, 0, -0.5),
    new THREE.Vector3(0.5, PEDESTAL_TOP + 1.05, 0.5),
  )
  particleGeo.boundingBox = fixedBox.clone()
  particleGeo.boundingSphere = fixedBox.getBoundingSphere(new THREE.Sphere())
  const dotTex = track(createDotTexture())
  const particleMat = track(
    new THREE.PointsMaterial({
      size: 0.05,
      map: dotTex,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  const particles = new THREE.Points(particleGeo, particleMat)
  particles.frustumCulled = false
  root.add(particles)

  const emitDir = new THREE.Vector3()
  function emit(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    count: number,
    speed: number,
    spread: number,
    color: readonly [number, number, number],
    life: number,
    buoyancy: number,
  ): void {
    for (let n = 0; n < count; n++) {
      const i = pNext
      pNext = (pNext + 1) % MAX_PARTICLES
      emitDir
        .set(dir.x + (rand() - 0.5) * spread, dir.y + (rand() - 0.5) * spread, dir.z + (rand() - 0.5) * spread)
        .normalize()
        .multiplyScalar(speed * (0.5 + rand() * 0.8))
      pPos.set([origin.x, origin.y, origin.z], i * 3)
      pVel.set([emitDir.x, emitDir.y, emitDir.z], i * 3)
      pBase.set(color, i * 3)
      pMaxLife[i] = pLife[i] = life * (0.6 + rand() * 0.6)
      pBuoyancy[i] = buoyancy
    }
  }

  function updateParticles(dt: number): void {
    const drag = Math.exp(-dt * 2.2)
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const k = i * 3
      if (pLife[i] <= 0) {
        pCol[k] = pCol[k + 1] = pCol[k + 2] = 0
        continue
      }
      pLife[i] -= dt
      pVel[k] *= drag
      pVel[k + 1] = pVel[k + 1] * drag + pBuoyancy[i] * dt
      pVel[k + 2] *= drag
      pPos[k] += pVel[k] * dt
      pPos[k + 1] += pVel[k + 1] * dt
      pPos[k + 2] += pVel[k + 2] * dt
      const fade = Math.max(0, pLife[i] / pMaxLife[i])
      pCol[k] = pBase[k] * fade
      pCol[k + 1] = pBase[k + 1] * fade
      pCol[k + 2] = pBase[k + 2] * fade
    }
    particleGeo.attributes.position.needsUpdate = true
    particleGeo.attributes.color.needsUpdate = true
  }

  // ---- 破片（木っ端みじん用）。root のローカル座標で跳ねる ----
  const fragments = track(
    new THREE.InstancedMesh(track(new THREE.DodecahedronGeometry(1, 0)), bustMat, FRAGMENTS),
  )
  fragments.name = 'statue-fragments'
  fragments.count = 0
  fragments.visible = false
  fragments.frustumCulled = false
  fragments.boundingBox = fixedBox.clone()
  fragments.boundingSphere = fixedBox.getBoundingSphere(new THREE.Sphere())
  root.add(fragments)
  const hitTargets: THREE.Object3D[] = [pedestal, bust, fragments]
  function setBustHitTarget(enabled: boolean): void {
    const index = hitTargets.indexOf(bust)
    if (enabled && index < 0) hitTargets.splice(1, 0, bust)
    else if (!enabled && index >= 0) hitTargets.splice(index, 1)
  }
  const fPos = new Float32Array(FRAGMENTS * 3)
  const fVel = new Float32Array(FRAGMENTS * 3)
  const fHome = new Float32Array(FRAGMENTS * 3)
  const fFrom = new Float32Array(FRAGMENTS * 3)
  const fQuat = new Float32Array(FRAGMENTS * 4)
  const fFromQuat = new Float32Array(FRAGMENTS * 4)
  const fAxis = new Float32Array(FRAGMENTS * 3)
  const fSpin = new Float32Array(FRAGMENTS)
  const fSize = new Float32Array(FRAGMENTS)
  const fRest = new Uint8Array(FRAGMENTS)

  // 衝撃の輪
  const shockGeo = track(new THREE.RingGeometry(0.85, 1, 64))
  shockGeo.rotateX(-Math.PI / 2)
  const shockMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfff1d8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  )
  const shock = new THREE.Mesh(shockGeo, shockMat)
  shock.visible = false
  root.add(shock)

  // ---- 客の位置（描画直前に渡されるカメラから取る。契約を広げずに済む） ----
  const cameraWorld = new THREE.Vector3()
  let cameraSeen = false
  skull.onBeforeRender = (_renderer, _scene, camera) => {
    cameraWorld.setFromMatrixPosition(camera.matrixWorld)
    cameraSeen = true
  }

  // ---- 状態 ----
  let phase: Phase = 'intact'
  let sneezeT = -1 // くしゃみ開始からの秒。-1 は休み
  let sneezeEmitted = false
  let shatterPending = false
  let inhaleDur = INHALE
  let anger = 0
  let angerTarget = 0
  let tracking = false
  let blinkIn = 2 + rand() * 3
  let blinkT = -1
  let steamAcc = 0
  let reassembleIn = 0
  let rewindT = 0
  let popT = -1 // 戻った直後の弾み
  let shockT = -1

  const offMode = ctx.events.on('mode:changed', ({ to }) => {
    // 呼び込みに戻ったら機嫌を直して前を向く（次のプレイは count=1 から）。砕けていたらすぐ戻す
    if (to === 'attract') {
      angerTarget = 0
      tracking = false
      if (phase === 'shattered') startRewind()
    }
  })

  // 作業用
  const gaze = new THREE.Vector3()
  const gazeTarget = new THREE.Vector3()
  const local = new THREE.Vector3()
  const v1 = new THREE.Vector3()
  const v2 = new THREE.Vector3()
  const q1 = new THREE.Quaternion()
  const q2 = new THREE.Quaternion()
  const qIdentity = new THREE.Quaternion()
  const scale1 = new THREE.Vector3()
  const m1 = new THREE.Matrix4()
  const up = new THREE.Vector3(0, 1, 0)
  let gazeInitialized = false

  const easeIn = (t: number) => t * t
  const easeOut = (t: number) => 1 - (1 - t) * (1 - t)
  const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)

  /** 胸像ローカルの点を root ローカルへ */
  const bustToRoot = (p: THREE.Vector3) => root.worldToLocal(bust.localToWorld(p))

  function sneeze(dt: number, power: number) {
    let pitch = 0
    let squint = 1
    let mouthOpen = 1
    let recoil = 0
    let inhale = 0
    let browLift = 0
    let swell = 0 // 木っ端みじん前の膨らみ（0..1）
    nose.rotation.z = 0
    if (sneezeT >= 0) {
      sneezeT += dt
      const t = sneezeT
      if (t < inhaleDur) {
        // 予備動作：顔を上げて息を吸う。鼻がむずむずする
        const u = t / inhaleDur
        pitch = -0.38 * easeIn(u) * power
        squint = shatterPending ? 1 + 0.5 * u : 1 - 0.6 * u // 砕ける前は目を見開く
        mouthOpen = 1 + 1.5 * u
        inhale = u
        browLift = u
        if (shatterPending) swell = easeIn(u)
        nose.rotation.z = Math.sin(t * 45) * 0.18 * u
      } else if (t < inhaleDur + BURST) {
        // 本動作：ハックション
        const u = (t - inhaleDur) / BURST
        if (!sneezeEmitted) {
          sneezeEmitted = true
          if (shatterPending) {
            shatter()
            return null
          }
          burstFromNose(power)
        }
        pitch = THREE.MathUtils.lerp(-0.38, 0.42, easeOut(u)) * power
        squint = 0.15
        mouthOpen = 4.2
        recoil = easeOut(u)
        inhale = 1 - u
      } else if (t < inhaleDur + BURST + SETTLE) {
        // 余韻：ぐらぐらと戻る
        const v = t - inhaleDur - BURST
        const damp = Math.exp(-v * 4.5)
        pitch = 0.42 * damp * Math.cos(v * 14) * power
        squint = 0.15 + 0.85 * Math.min(1, v / 0.3)
        mouthOpen = 1 + 3.2 * damp
        recoil = damp * Math.cos(v * 11)
      } else {
        sneezeT = -1
      }
    }
    return { pitch, squint, mouthOpen, recoil, inhale, browLift, swell }
  }

  /** 鼻の位置と向き（root ローカル）を v1 / v2 に入れる */
  function noseOriginAndDir(): void {
    head.updateWorldMatrix(true, true)
    root.worldToLocal(nose.getWorldPosition(v1))
    v2.set(0, 0, 1).applyQuaternion(head.getWorldQuaternion(q1))
    v2.applyQuaternion(root.getWorldQuaternion(q2).invert())
    v2.y -= 0.15
  }

  function burstFromNose(power: number) {
    noseOriginAndDir()
    const n = Math.round(110 + 80 * ((power - 1) / 0.6))
    emit(v1, v2, n, 2.8 * power, 0.45, [0.9, 0.95, 1.0], 1.0, -1.6)
    emit(v1, v2, 40, 1.0, 1.1, [0.5, 0.52, 0.55], 1.5, 0.15)
  }

  function shatter(): void {
    noseOriginAndDir()
    emit(v1, v2, 160, 4.0, 0.6, [0.95, 0.98, 1.0], 1.2, -1.6)

    bust.updateWorldMatrix(true, true)
    const center = bustToRoot(local.set(0, 0.4, 0)).clone()
    for (let i = 0; i < FRAGMENTS; i++) {
      // 4割は頭、6割は胴の中から
      if (i % 5 < 2) {
        v1.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().multiplyScalar(Math.cbrt(rand()) * 0.14)
        v1.y += NECK_Y + HEAD_OFFSET
      } else {
        v1.set((rand() - 0.5) * 0.66, 0.12 + rand() * 0.36, (rand() - 0.5) * 0.36)
      }
      bustToRoot(v1)
      fHome.set([v1.x, v1.y, v1.z], i * 3)
      fPos.set([v1.x, v1.y, v1.z], i * 3)
      v2.subVectors(v1, center).normalize().multiplyScalar(1.6 + rand() * 2.2)
      fVel.set([v2.x + (rand() - 0.5), v2.y + 1.6 + rand() * 2.2, v2.z + (rand() - 0.5)], i * 3)
      fQuat.set([0, 0, 0, 1], i * 4)
      v2.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize()
      fAxis.set([v2.x, v2.y, v2.z], i * 3)
      fSpin[i] = (rand() - 0.5) * 24
      fSize[i] = BUST_SCALE * (rand() < 0.15 ? 0.07 + rand() * 0.04 : 0.025 + rand() * 0.035)
      fRest[i] = 0
    }
    fragments.count = FRAGMENTS
    fragments.visible = true
    bust.visible = false
    setBustHitTarget(false)
    writeFragments()

    // 粉塵と衝撃の輪
    emit(center, up, 140, 1.6, 2.2, [0.62, 0.6, 0.56], 2.2, 0.25)
    shock.position.copy(center)
    shock.visible = true
    shockT = 0

    phase = 'shattered'
    reassembleIn = REASSEMBLE_AFTER
    sneezeT = -1
    shatterPending = false
  }

  function hopFragments(): void {
    for (let i = 0; i < FRAGMENTS; i++) {
      fRest[i] = 0
      fVel[i * 3] += (rand() - 0.5) * 1.2
      fVel[i * 3 + 1] = 1.4 + rand() * 2.2
      fVel[i * 3 + 2] += (rand() - 0.5) * 1.2
      fSpin[i] = (rand() - 0.5) * 16
    }
    emit(v1.set(0, 0.2, 0), up, 40, 1.0, 2.5, [0.6, 0.58, 0.55], 1.4, 0.2)
  }

  function updateFragments(dt: number): void {
    for (let i = 0; i < FRAGMENTS; i++) {
      if (fRest[i]) continue
      const k = i * 3
      fVel[k + 1] -= GRAVITY * dt
      fPos[k] += fVel[k] * dt
      fPos[k + 1] += fVel[k + 1] * dt
      fPos[k + 2] += fVel[k + 2] * dt
      // 回転
      q1.setFromAxisAngle(v1.fromArray(fAxis, k), fSpin[i] * dt)
      q2.fromArray(fQuat, i * 4).premultiply(q1).toArray(fQuat, i * 4)
      // 床か台座の天板で跳ねる
      const onPedestal =
        Math.abs(fPos[k]) < PEDESTAL_HALF && Math.abs(fPos[k + 2]) < PEDESTAL_HALF && fPos[k + 1] > PEDESTAL_TOP - 0.15
      const floorY = (onPedestal ? PEDESTAL_TOP : 0) + fSize[i] * 0.7
      if (fPos[k + 1] < floorY) {
        fPos[k + 1] = floorY
        if (fVel[k + 1] < 0) fVel[k + 1] *= -0.35
        fVel[k] *= 0.72
        fVel[k + 2] *= 0.72
        fSpin[i] *= 0.6
        if (Math.abs(fVel[k + 1]) < 0.35 && Math.hypot(fVel[k], fVel[k + 2]) < 0.12) {
          fVel[k] = fVel[k + 1] = fVel[k + 2] = 0
          fRest[i] = 1
        }
      }
      // 床を転がる間の摩擦
      if (fPos[k + 1] <= floorY + 0.005) {
        const friction = Math.exp(-dt * 4)
        fVel[k] *= friction
        fVel[k + 2] *= friction
      }
      // 散らばる範囲の外へ出たら内側へ跳ね返す
      const r = Math.hypot(fPos[k], fPos[k + 2])
      if (r > SCATTER_RADIUS) {
        const nx = fPos[k] / r
        const nz = fPos[k + 2] / r
        fPos[k] = nx * SCATTER_RADIUS
        fPos[k + 2] = nz * SCATTER_RADIUS
        const out = fVel[k] * nx + fVel[k + 2] * nz
        if (out > 0) {
          fVel[k] -= 1.5 * out * nx
          fVel[k + 2] -= 1.5 * out * nz
        }
      }
    }
  }

  function startRewind(): void {
    fFrom.set(fPos)
    fFromQuat.set(fQuat)
    rewindT = 0
    phase = 'rewinding'
  }

  function updateRewind(dt: number): void {
    rewindT += dt
    const u = easeInOut(Math.min(1, rewindT / REWIND))
    for (let i = 0; i < FRAGMENTS; i++) {
      const k = i * 3
      fPos[k] = THREE.MathUtils.lerp(fFrom[k], fHome[k], u)
      fPos[k + 1] = THREE.MathUtils.lerp(fFrom[k + 1], fHome[k + 1], u) + Math.sin(u * Math.PI) * 0.5
      fPos[k + 2] = THREE.MathUtils.lerp(fFrom[k + 2], fHome[k + 2], u)
      q1.fromArray(fFromQuat, i * 4).slerp(qIdentity, u).toArray(fQuat, i * 4)
    }
    if (rewindT >= REWIND) {
      fragments.visible = false
      fragments.count = 0
      bust.visible = true
      setBustHitTarget(true)
      phase = 'intact'
      popT = 0
      emit(bustToRoot(local.set(0, 0.4, 0)), up, 50, 1.2, 2.5, [0.7, 0.68, 0.64], 1.0, 0.3)
    }
  }

  function writeFragments(): void {
    for (let i = 0; i < FRAGMENTS; i++) {
      m1.compose(v1.fromArray(fPos, i * 3), q1.fromArray(fQuat, i * 4), scale1.setScalar(fSize[i]))
      fragments.setMatrixAt(i, m1)
    }
    fragments.instanceMatrix.needsUpdate = true
  }

  function steam(dt: number) {
    if (anger < 0.95 || phase !== 'intact') return
    steamAcc += dt * 30
    while (steamAcc >= 1) {
      steamAcc -= 1
      const ear = ears[rand() < 0.5 ? 0 : 1]
      root.worldToLocal(ear.getWorldPosition(v1))
      emit(v1, up, 1, 0.5, 0.6, [0.6, 0.6, 0.62], 1.3, 0.55)
    }
  }

  function updateShock(dt: number): void {
    if (shockT < 0) return
    shockT += dt
    const u = shockT / 0.6
    if (u >= 1) {
      shock.visible = false
      shockT = -1
      return
    }
    shock.scale.setScalar(0.2 + easeOut(u) * 3)
    shockMat.opacity = (1 - u) * 0.9
  }

  return {
    id: 'statue',
    object: root,
    // 粒子（Points）は判定が広すぎるので含めない。砕けた破片は触れる
    hitTargets,

    touch(count) {
      angerTarget = THREE.MathUtils.clamp((count - 1) / (MAX_ANGER_AT - 1), 0, 1)
      if (count >= 2) tracking = true
      if (phase === 'shattered') {
        hopFragments()
        reassembleIn = Math.max(reassembleIn, 2.5)
        return
      }
      if (phase === 'rewinding') return
      // 吸い込み中の連打では始め直さない（始め直すと永遠にくしゃみが出ない）
      if (sneezeT < 0 || sneezeT >= inhaleDur) {
        sneezeT = 0
        sneezeEmitted = false
        shatterPending = count >= SHATTER_AT
        inhaleDur = shatterPending ? SHATTER_INHALE : INHALE
      }
    },

    update(dt, elapsed) {
      anger = THREE.MathUtils.lerp(anger, angerTarget, 1 - Math.exp(-dt / 0.4))

      if (phase === 'shattered') {
        updateFragments(dt)
        writeFragments()
        // 砕けた直後の破片は赤熱していて、だんだん冷める
        bustMat.emissiveIntensity = THREE.MathUtils.lerp(bustMat.emissiveIntensity, anger * 0.35, 1 - Math.exp(-dt * 1.5))
        reassembleIn -= dt
        if (reassembleIn <= 0) startRewind()
      } else if (phase === 'rewinding') {
        updateRewind(dt)
        if (phase === 'rewinding') writeFragments()
      }
      updateShock(dt)

      if (phase === 'intact') {
        const power = 1 + anger * 0.6
        const s = sneeze(dt, power) ?? {
          pitch: 0,
          squint: 1,
          mouthOpen: 1,
          recoil: 0,
          inhale: 0,
          browLift: 0,
          swell: 0,
        }

        // 呼吸＋吸い込み＋砕ける前の膨らみ。戻った直後は弾む
        const breath = Math.sin(elapsed * 1.6) * 0.006
        let pop = 0
        if (popT >= 0) {
          popT += dt
          pop = Math.exp(-popT * 6) * Math.sin(popT * 22) * 0.08
          if (popT > 1) popT = -1
        }
        const swell = s.swell * 0.28
        bust.scale.set(
          BUST_SCALE * (1 + s.inhale * 0.04 + swell + pop),
          BUST_SCALE * (1 + breath + s.inhale * 0.03 + swell * 0.8 - pop),
          BUST_SCALE * (1 + s.inhale * 0.05 + swell + pop),
        )
        // 反動と怒りの震え。砕ける直前はガタガタ
        const shiver = Math.max(0, anger - 0.6) * 0.004 + s.swell * 0.025
        bust.position.set(
          Math.sin(elapsed * 53) * shiver,
          PEDESTAL_TOP + Math.abs(Math.sin(elapsed * 61)) * s.swell * 0.015,
          -s.recoil * 0.04 * power + Math.cos(elapsed * 47) * s.swell * 0.01,
        )
        bust.rotation.x = s.recoil * 0.1 * power

        // 視線：2回目以降は客、それまでは正面の遠く
        root.updateWorldMatrix(true, false)
        if (tracking && cameraSeen) gazeTarget.copy(cameraWorld)
        else gazeTarget.copy(root.localToWorld(local.set(0, PEDESTAL_TOP + 0.8, 5)))
        if (!gazeInitialized) {
          gaze.copy(gazeTarget)
          gazeInitialized = true
        }
        gaze.lerp(gazeTarget, 1 - Math.exp(-dt * 6))

        // 首は視線の半分ほど向く（残りは目で追う）
        bust.updateWorldMatrix(true, false)
        bust.worldToLocal(local.copy(gaze)).sub(neck.position)
        local.y -= HEAD_OFFSET
        const yaw = THREE.MathUtils.clamp(Math.atan2(local.x, local.z) * 0.55, -0.6, 0.6)
        const lookPitch = THREE.MathUtils.clamp(
          -Math.atan2(local.y, Math.hypot(local.x, local.z)) * 0.55,
          -0.35,
          0.35,
        )
        const tremble = Math.sin(elapsed * 47) * (0.03 * Math.max(0, anger - 0.4) + s.swell * 0.08)
        neck.rotation.set(lookPitch + s.pitch, yaw, tremble)

        // 目：視線の点を見る。瞬き・くしゃみで細め、砕ける前は見開いて飛び出す
        head.updateWorldMatrix(true, false)
        if (blinkT >= 0) {
          blinkT += dt
          if (blinkT > 0.14) blinkT = -1
        } else if ((blinkIn -= dt) <= 0) {
          blinkT = 0
          blinkIn = 2 + rand() * 3.5
        }
        const blink = blinkT >= 0 ? 1 - Math.sin((blinkT / 0.14) * Math.PI) * 0.9 : 1
        const eyeOpen = Math.min(blink * (1 + s.swell * 0.5), s.squint) * (1 - anger * 0.25 * (1 - s.swell))
        const bulge = 1 + s.swell * 0.6
        for (const eye of eyes) {
          eye.lookAt(gaze)
          eye.scale.set(bulge, Math.max(0.08, eyeOpen) * bulge, bulge)
        }

        // 眉：怒るほど内側が下がる。吸い込みで上がる
        const browAngle = anger * 0.55
        brows[0].rotation.z = -browAngle
        brows[1].rotation.z = browAngle
        for (const brow of brows) brow.position.y = 0.062 - anger * 0.008 + s.browLift * 0.01

        // 口：くしゃみで開き、怒ると横に引き結ぶ
        const grit = s.mouthOpen > 1.05 ? 0 : anger
        mouth.scale.set(1 + grit * 0.25, s.mouthOpen * (1 - grit * 0.4), 1)

        // 顔色と目の光：怒るほど赤く、最大で脈打つ。砕ける直前は激しく点滅
        const pulse = anger > 0.95 ? (Math.sin(elapsed * 9) + 1) * 0.5 : 0
        const flash = s.swell > 0 ? (Math.sin(elapsed * 30) + 1) * 0.5 * s.swell : 0
        bustMat.emissiveIntensity = anger * 0.35 + pulse * 0.15 + flash * 0.9
        pupilMat.emissiveIntensity = Math.max(0, anger - 0.7) * 6 + s.swell * 6
      }

      steam(dt)
      updateParticles(dt)
    },

    dispose() {
      offMode()
      skull.onBeforeRender = () => {}
      for (const d of disposables) d.dispose()
    },
  }
}
