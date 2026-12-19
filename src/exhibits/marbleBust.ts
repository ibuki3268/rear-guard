// 胸像（実物モデル版）。Poly Haven「Marble Bust 01」（CC0）を読み込んで台座に載せる。
// モデル：public/models/marble_bust_01/（1k テクスチャ版。約17k三角形・約0.9MB）
//   出典 https://polyhaven.com/a/marble_bust_01
//
// 触ると：くしゃみ（のけぞって前へ。鼻から飛沫）。回数が増えるほど怒る（赤らむ・震える・目が光る・耳から湯気）。
// 6回目で膨らんで木っ端みじん。モデル自身の面を約50片に割って飛ばすので、顔のまま砕ける。
// 5秒後（呼び込みに戻ったら即）に巻き戻って元通り。
// 1枚のメッシュなので、statue.ts のように眉や目を個別には動かさない（全体の動き・色・光で見せる）。
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Exhibit, ExhibitContext, Rng } from '../contracts'

// ---- 寸法（m）。root の原点は床、胸像の原点は台座の天板 ----
const PEDESTAL_TOP = 1.17
const PEDESTAL_HALF = 0.425
/** モデルは礎盤込みで高さ約0.51m。展示室で映えるよう等身大寄りに拡大する */
const BUST_SCALE = 1.45
const MODEL_PATH = 'models/marble_bust_01/marble_bust_01_1k.gltf'

// モデル座標（拡大前）での顔の位置。モデルは +Z が正面で、首がやや右（-X 側）を向いている
const HEAD_CENTER = new THREE.Vector3(-0.0035, 0.39, 0)
const HEAD_YAW = Math.atan2(-0.035, 0.155)
const NOSE = new THREE.Vector3(-0.038, 0.347, 0.158)
/** 顔の向きで回した、頭の中心からの位置 */
const onHead = (x: number, y: number, z: number) =>
  new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), HEAD_YAW).add(HEAD_CENTER)
const EYES = [onHead(-0.031, -0.008, 0.128), onHead(0.031, -0.008, 0.128)]
const EARS = [onHead(-0.098, 0, -0.01), onHead(0.098, 0, -0.01)]

// ---- 動き ----
const INHALE = 0.55
const SHATTER_INHALE = 1.1
const BURST = 0.18
const SETTLE = 0.9
const REASSEMBLE_AFTER = 5
const REWIND = 1.0
const MAX_ANGER_AT = 5
const SHATTER_AT = 6

const MAX_PARTICLES = 480
/** 砕けたときの片の数（モデルの面を分ける数） */
const SHARDS = 48
const GRAVITY = 9.8
const SCATTER_RADIUS = 2.5

type Phase = 'intact' | 'shattered' | 'rewinding'

/** 読み込んだモデル（モデル座標のまま。拡大はこちらでする） */
export interface BustModel {
  geometry: THREE.BufferGeometry
  material: THREE.MeshStandardMaterial
}

/** glTF を読み込み、最初のメッシュを取り出す（ノードの移動はジオメトリに焼き込む） */
async function loadBustModel(): Promise<BustModel> {
  const gltf = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + MODEL_PATH)
  gltf.scene.updateMatrixWorld(true)
  let found: THREE.Mesh | undefined
  gltf.scene.traverse((o) => {
    if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh
  })
  if (!found) throw new Error('marble_bust_01: メッシュが見つからない')
  const geometry = found.geometry.clone().applyMatrix4(found.matrixWorld)
  const source = Array.isArray(found.material) ? found.material[0] : found.material
  const material =
    source instanceof THREE.MeshStandardMaterial
      ? source
      : new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.5 })
  return { geometry, material }
}

/** 共有の rng から1回だけ引いて、自分専用の乱数列を作る（毎フレームの乱数で他の並びをずらさない） */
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

/**
 * モデルの面を SHARDS 個の片に分ける。種は面の中からランダムに選ぶので、
 * 作り込みの細かい顔ほど片が多くなる。各面は重心が一番近い種の片に入る。
 * 返す座標は片の中心からの相対（拡大済み）。
 */
function buildShards(source: THREE.BufferGeometry, rand: () => number) {
  const geo = source.index ? source.toNonIndexed() : source.clone()
  const pos = geo.attributes.position
  const nrm = geo.attributes.normal
  const uv = geo.attributes.uv
  const triCount = pos.count / 3

  const centroid = new Float32Array(triCount * 3)
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      centroid[t * 3 + k] =
        (pos.getComponent(t * 3, k) + pos.getComponent(t * 3 + 1, k) + pos.getComponent(t * 3 + 2, k)) / 3
    }
  }
  const seeds = new Float32Array(SHARDS * 3)
  for (let s = 0; s < SHARDS; s++) {
    const t = Math.floor(rand() * triCount)
    seeds.set(centroid.subarray(t * 3, t * 3 + 3), s * 3)
  }
  const owner = new Uint16Array(triCount)
  const counts = new Uint32Array(SHARDS)
  for (let t = 0; t < triCount; t++) {
    let best = 0
    let bestD = Infinity
    for (let s = 0; s < SHARDS; s++) {
      const dx = centroid[t * 3] - seeds[s * 3]
      const dy = centroid[t * 3 + 1] - seeds[s * 3 + 1]
      const dz = centroid[t * 3 + 2] - seeds[s * 3 + 2]
      const d = dx * dx + dy * dy + dz * dz
      if (d < bestD) {
        bestD = d
        best = s
      }
    }
    owner[t] = best
    counts[best]++
  }

  // 片ごとに面を並べ直す（片 s の頂点は start[s] から counts[s]*3 個）
  const start = new Uint32Array(SHARDS)
  for (let s = 1; s < SHARDS; s++) start[s] = start[s - 1] + counts[s - 1] * 3
  const fill = start.slice()
  const center = new Float32Array(SHARDS * 3)
  for (let t = 0; t < triCount; t++) {
    const s = owner[t]
    for (let k = 0; k < 3; k++) center[s * 3 + k] += centroid[t * 3 + k] / counts[s]
  }
  const local = new Float32Array(pos.count * 3)
  const normal = new Float32Array(pos.count * 3)
  const uvs = new Float32Array(pos.count * 2)
  for (let t = 0; t < triCount; t++) {
    const s = owner[t]
    for (let v = 0; v < 3; v++) {
      const src = t * 3 + v
      const dst = fill[s]++
      for (let k = 0; k < 3; k++) {
        local[dst * 3 + k] = (pos.getComponent(src, k) - center[s * 3 + k]) * BUST_SCALE
        normal[dst * 3 + k] = nrm ? nrm.getComponent(src, k) : 0
      }
      if (uv) {
        uvs[dst * 2] = uv.getX(src)
        uvs[dst * 2 + 1] = uv.getY(src)
      }
    }
  }
  geo.dispose()
  for (let k = 0; k < center.length; k++) center[k] *= BUST_SCALE
  return { local, normal, uvs, start, counts, center, vertexCount: pos.count }
}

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
  const engrave = (text: string, y: number, px: number) => {
    c.font = `600 ${px}px ${mincho}`
    c.fillStyle = 'rgba(255,235,180,0.35)'
    c.fillText(text, w / 2 + 2, y + 2)
    c.fillStyle = '#2a1a06'
    c.fillText(text, w / 2, y)
  }
  engrave('胸像《大理石の男》', h * 0.4, 84)
  engrave('お手を触れないでください', h * 0.74, 46)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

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

/**
 * @param loadModel 確認用に差し替えられる（既定は glTF の読み込み）
 */
export function createMarbleBustExhibit(
  ctx: ExhibitContext,
  loadModel: () => Promise<BustModel> = loadBustModel,
): Exhibit {
  const rand = forkRng(ctx.rng)
  const root = new THREE.Group()
  root.name = 'exhibit-marble-bust'

  const disposables: { dispose: () => void }[] = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }
  let disposed = false

  // ---- 台座（statue.ts と同じ形） ----
  const pedestalMat = track(new THREE.MeshStandardMaterial({ color: 0xd8d0c2, roughness: 0.6 }))
  const panelMat = track(new THREE.MeshStandardMaterial({ color: 0x9e9486, roughness: 0.7 }))
  const goldMat = track(
    new THREE.MeshStandardMaterial({ color: 0xd1a54a, roughness: 0.32, metalness: 0.55 }),
  )
  const plateMat = track(
    new THREE.MeshStandardMaterial({ map: track(createPlateTexture()), roughness: 0.4, metalness: 0.6 }),
  )
  const pedestal = new THREE.Group()
  pedestal.name = 'marble-bust-pedestal'
  root.add(pedestal)
  const box = (
    w: number,
    h: number,
    d: number,
    r: number,
    mat: THREE.Material,
    y: number,
    z = 0,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(track(new RoundedBoxGeometry(w, h, d, 2, r)), mat)
    m.position.set(0, y, z)
    pedestal.add(m)
    return m
  }
  box(0.95, 0.12, 0.95, 0.03, pedestalMat, 0.06)
  box(0.82, 0.06, 0.82, 0.02, pedestalMat, 0.15)
  box(0.7, 0.83, 0.7, 0.02, pedestalMat, 0.18 + 0.83 / 2)
  box(0.78, 0.06, 0.78, 0.02, pedestalMat, 1.04)
  box(0.73, 0.025, 0.73, 0.008, goldMat, 0.99)
  box(0.9, 0.1, 0.9, 0.03, pedestalMat, PEDESTAL_TOP - 0.05)
  const infoPanel = box(0.5, 0.62, 0.02, 0.008, panelMat, 0.58, 0.35)
  const plate = new THREE.Mesh(track(new THREE.PlaneGeometry(0.46, 0.13)), plateMat)
  plate.position.set(0, 0.79, 0.362)
  pedestal.add(plate)

  // ---- 胸像（読み込み後に中身が入る） ----
  const bust = new THREE.Group()
  bust.name = 'marble-bust'
  bust.position.y = PEDESTAL_TOP
  bust.scale.setScalar(BUST_SCALE)
  root.add(bust)
  let bustMesh: THREE.Mesh | null = null
  let bustMat: THREE.MeshStandardMaterial | null = null
  let shardMat: THREE.MeshStandardMaterial | null = null

  // 目の光（怒り最大と砕ける直前だけ）
  const dotTex = track(createDotTexture())
  const eyeGlowMat = track(
    new THREE.SpriteMaterial({
      map: dotTex,
      color: 0xff2200,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  const eyeGlows = EYES.map((p) => {
    const s = new THREE.Sprite(eyeGlowMat)
    s.position.copy(p)
    s.visible = false
    s.raycast = () => {} // 触る判定は像の本体だけで取る
    bust.add(s)
    return s
  })

  // ---- 粒子（飛沫・湯気・粉塵）。root ローカルで動かす ----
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
  const fixedBox = new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, PEDESTAL_TOP + 0.9, 0.5))
  particleGeo.boundingBox = fixedBox.clone()
  particleGeo.boundingSphere = fixedBox.getBoundingSphere(new THREE.Sphere())
  const particles = new THREE.Points(
    particleGeo,
    track(
      new THREE.PointsMaterial({
        size: 0.05,
        map: dotTex,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    ),
  )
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

  // ---- 破片：モデルの面を割った片。読み込み後に作る ----
  let shards: ReturnType<typeof buildShards> | null = null
  let shardMesh: THREE.Mesh | null = null
  const fPos = new Float32Array(SHARDS * 3)
  const fVel = new Float32Array(SHARDS * 3)
  const fHome = new Float32Array(SHARDS * 3)
  const fFrom = new Float32Array(SHARDS * 3)
  const fQuat = new Float32Array(SHARDS * 4)
  const fFromQuat = new Float32Array(SHARDS * 4)
  const fAxis = new Float32Array(SHARDS * 3)
  const fSpin = new Float32Array(SHARDS)
  const fRest = new Uint8Array(SHARDS)
  /** 片の一番低い頂点の、中心からの高さ（直前の書き込み時）。床との当たりに使う */
  const fLow = new Float32Array(SHARDS)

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

  const hitTargets: THREE.Object3D[] = [pedestal, bust]

  // ---- 読み込み ----
  loadModel().then(
    (model) => {
      if (disposed) {
        const m = model.material
        for (const tex of [m.map, m.normalMap, m.roughnessMap]) tex?.dispose()
        m.dispose()
        model.geometry.dispose()
        return
      }
      track(model.geometry)
      for (const tex of [model.material.map, model.material.normalMap, model.material.roughnessMap]) {
        if (tex) track(tex)
      }
      bustMat = track(model.material)
      bustMat.emissive = new THREE.Color(0xff2a10)
      bustMat.emissiveIntensity = 0
      bustMesh = new THREE.Mesh(model.geometry, bustMat)
      bustMesh.name = 'marble-bust-model'
      bustMesh.onBeforeRender = (_r, _s, camera) => {
        cameraWorld.setFromMatrixPosition(camera.matrixWorld)
        cameraSeen = true
      }
      bust.add(bustMesh)

      // 割れた片は内側が見えるので両面で描く
      shardMat = track(bustMat.clone())
      shardMat.side = THREE.DoubleSide
      shards = buildShards(model.geometry, rand)
      const g = track(new THREE.BufferGeometry())
      const dyn = () =>
        new THREE.BufferAttribute(new Float32Array(shards!.vertexCount * 3), 3).setUsage(THREE.DynamicDrawUsage)
      g.setAttribute('position', dyn())
      g.setAttribute('normal', dyn())
      g.setAttribute('uv', new THREE.BufferAttribute(shards.uvs, 2))
      const scatterBox = new THREE.Box3(
        new THREE.Vector3(-SCATTER_RADIUS, 0, -SCATTER_RADIUS),
        new THREE.Vector3(SCATTER_RADIUS, PEDESTAL_TOP + 2, SCATTER_RADIUS),
      )
      g.boundingBox = scatterBox
      g.boundingSphere = scatterBox.getBoundingSphere(new THREE.Sphere())
      shardMesh = new THREE.Mesh(g, shardMat)
      shardMesh.name = 'marble-bust-shards'
      shardMesh.visible = false
      root.add(shardMesh)
      hitTargets.push(shardMesh)
    },
    (error: unknown) => {
      console.error('[marbleBust] モデルの読み込みに失敗', error)
    },
  )

  // ---- 状態 ----
  let phase: Phase = 'intact'
  let sneezeT = -1 // くしゃみ開始からの秒。-1 は休み
  let sneezeEmitted = false
  let shatterPending = false
  let inhaleDur = INHALE
  let anger = 0
  let angerTarget = 0
  let tracking = false
  let yaw = 0
  let steamAcc = 0
  let reassembleIn = 0
  let rewindT = 0
  let popT = -1 // 戻った直後の弾み
  let shockT = -1

  const offMode = ctx.events.on('mode:changed', ({ to }) => {
    // 呼び込みに戻ったら機嫌を直して前を向く。砕けていたらすぐ戻す
    if (to === 'attract') {
      angerTarget = 0
      tracking = false
      shatterPending = false
      if (phase === 'shattered') startRewind()
    }
  })

  // 作業用
  const v1 = new THREE.Vector3()
  const v2 = new THREE.Vector3()
  const center = new THREE.Vector3()
  const q1 = new THREE.Quaternion()
  const q2 = new THREE.Quaternion()
  const qIdentity = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const easeIn = (t: number) => t * t
  const easeOut = (t: number) => 1 - (1 - t) * (1 - t)
  const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)

  /** 胸像（モデル座標）の点を root ローカルへ */
  const bustToRoot = (p: THREE.Vector3) => {
    bust.updateWorldMatrix(true, false)
    return root.worldToLocal(bust.localToWorld(p))
  }

  /** 鼻の位置と向き（root ローカル）を v1 / v2 に入れる */
  function noseOriginAndDir(): void {
    bustToRoot(v1.copy(NOSE))
    v2.set(Math.sin(HEAD_YAW + bust.rotation.y), -0.15, Math.cos(HEAD_YAW + bust.rotation.y))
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
    if (!shards || !shardMesh || !shardMat || !bustMat) return

    // 元の姿勢（膨らみ・傾きなし）での片の位置を「家」にする。巻き戻しはここへ帰る
    bust.position.set(0, PEDESTAL_TOP, 0)
    bust.rotation.set(0, 0, 0)
    bust.scale.setScalar(BUST_SCALE)
    yaw = 0
    center.set(0, PEDESTAL_TOP + 0.3 * BUST_SCALE, 0)
    for (let i = 0; i < SHARDS; i++) {
      const k = i * 3
      v1.set(shards.center[k], shards.center[k + 1] + PEDESTAL_TOP, shards.center[k + 2])
      fHome.set([v1.x, v1.y, v1.z], k)
      fPos.set([v1.x, v1.y, v1.z], k)
      v2.subVectors(v1, center).normalize().multiplyScalar(1.4 + rand() * 2.2)
      fVel.set([v2.x + (rand() - 0.5), v2.y + 1.6 + rand() * 2.2, v2.z + (rand() - 0.5)], k)
      fQuat.set([0, 0, 0, 1], i * 4)
      v2.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize()
      fAxis.set([v2.x, v2.y, v2.z], k)
      fSpin[i] = (rand() - 0.5) * 18
      fRest[i] = shards.counts[i] === 0 ? 1 : 0
    }
    shardMat.emissiveIntensity = bustMat.emissiveIntensity
    writeShards()
    shardMesh.visible = true
    bust.visible = false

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

  function hopShards(): void {
    for (let i = 0; i < SHARDS; i++) {
      if (shards && shards.counts[i] === 0) continue
      fRest[i] = 0
      fVel[i * 3] += (rand() - 0.5) * 1.2
      fVel[i * 3 + 1] = 1.4 + rand() * 2.2
      fVel[i * 3 + 2] += (rand() - 0.5) * 1.2
      fSpin[i] = (rand() - 0.5) * 14
    }
    emit(v1.set(0, 0.2, 0), up, 40, 1.0, 2.5, [0.6, 0.58, 0.55], 1.4, 0.2)
  }

  function updateShards(dt: number): void {
    if (!shards) return
    for (let i = 0; i < SHARDS; i++) {
      if (fRest[i]) continue
      const k = i * 3
      fVel[k + 1] -= GRAVITY * dt
      fPos[k] += fVel[k] * dt
      fPos[k + 1] += fVel[k + 1] * dt
      fPos[k + 2] += fVel[k + 2] * dt
      q1.setFromAxisAngle(v1.fromArray(fAxis, k), fSpin[i] * dt)
      q2.fromArray(fQuat, i * 4).premultiply(q1).toArray(fQuat, i * 4)
      // 片の一番低い点で床・台座に当たる
      const onPedestal =
        Math.abs(fPos[k]) < PEDESTAL_HALF && Math.abs(fPos[k + 2]) < PEDESTAL_HALF && fPos[k + 1] > PEDESTAL_TOP - 0.15
      const floorY = (onPedestal ? PEDESTAL_TOP : 0) - fLow[i]
      if (fPos[k + 1] < floorY) {
        fPos[k + 1] = floorY
        if (fVel[k + 1] < 0) fVel[k + 1] *= -0.3
        fVel[k] *= 0.7
        fVel[k + 2] *= 0.7
        fSpin[i] *= 0.55
        if (Math.abs(fVel[k + 1]) < 0.35 && Math.hypot(fVel[k], fVel[k + 2]) < 0.12) {
          fVel[k] = fVel[k + 1] = fVel[k + 2] = 0
          fRest[i] = 1
        }
      }
      if (fPos[k + 1] <= floorY + 0.005) {
        const friction = Math.exp(-dt * 4)
        fVel[k] *= friction
        fVel[k + 2] *= friction
      }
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
    for (let i = 0; i < SHARDS; i++) {
      const k = i * 3
      fPos[k] = THREE.MathUtils.lerp(fFrom[k], fHome[k], u)
      fPos[k + 1] = THREE.MathUtils.lerp(fFrom[k + 1], fHome[k + 1], u) + Math.sin(u * Math.PI) * 0.5
      fPos[k + 2] = THREE.MathUtils.lerp(fFrom[k + 2], fHome[k + 2], u)
      q1.fromArray(fFromQuat, i * 4).slerp(qIdentity, u).toArray(fQuat, i * 4)
    }
    if (rewindT >= REWIND) {
      if (shardMesh) shardMesh.visible = false
      bust.visible = true
      phase = 'intact'
      popT = 0
      emit(center.set(0, PEDESTAL_TOP + 0.3 * BUST_SCALE, 0), up, 50, 1.2, 2.5, [0.7, 0.68, 0.64], 1.0, 0.3)
    }
  }

  /** 片ごとの位置・回転で頂点を書き換える */
  function writeShards(): void {
    if (!shards || !shardMesh) return
    const outPos = shardMesh.geometry.attributes.position as THREE.BufferAttribute
    const outNrm = shardMesh.geometry.attributes.normal as THREE.BufferAttribute
    const P = outPos.array as Float32Array
    const N = outNrm.array as Float32Array
    const { local, normal, start, counts } = shards
    for (let i = 0; i < SHARDS; i++) {
      q1.fromArray(fQuat, i * 4)
      const px = fPos[i * 3]
      const py = fPos[i * 3 + 1]
      const pz = fPos[i * 3 + 2]
      const end = start[i] + counts[i] * 3
      let low = 0
      for (let v = start[i]; v < end; v++) {
        const k = v * 3
        v1.set(local[k], local[k + 1], local[k + 2]).applyQuaternion(q1)
        if (v1.y < low) low = v1.y
        P[k] = v1.x + px
        P[k + 1] = v1.y + py
        P[k + 2] = v1.z + pz
        v1.set(normal[k], normal[k + 1], normal[k + 2]).applyQuaternion(q1)
        N[k] = v1.x
        N[k + 1] = v1.y
        N[k + 2] = v1.z
      }
      fLow[i] = low
    }
    outPos.needsUpdate = true
    outNrm.needsUpdate = true
  }

  function steam(dt: number) {
    if (anger < 0.95 || phase !== 'intact' || !bustMesh) return
    steamAcc += dt * 30
    while (steamAcc >= 1) {
      steamAcc -= 1
      bustToRoot(v1.copy(EARS[rand() < 0.5 ? 0 : 1]))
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

  /** くしゃみの進み具合。pitch は前後の傾き（負でのけぞる）。砕けたら null */
  function sneeze(dt: number, power: number) {
    let pitch = 0
    let recoil = 0
    let inhale = 0
    let swell = 0 // 木っ端みじん前の膨らみ（0..1）
    if (sneezeT >= 0) {
      sneezeT += dt
      const t = sneezeT
      if (t < inhaleDur) {
        // 予備動作：のけぞって息を吸う
        const u = t / inhaleDur
        pitch = -0.16 * easeIn(u) * power
        inhale = u
        if (shatterPending) swell = easeIn(u)
      } else if (t < inhaleDur + BURST) {
        // 本動作：ハックション
        const u = (t - inhaleDur) / BURST
        if (!sneezeEmitted) {
          sneezeEmitted = true
          if (shatterPending && shards) {
            shatter()
            return null
          }
          burstFromNose(power)
        }
        pitch = THREE.MathUtils.lerp(-0.16, 0.2, easeOut(u)) * power
        recoil = easeOut(u)
        inhale = 1 - u
      } else if (t < inhaleDur + BURST + SETTLE) {
        // 余韻：ぐらぐらと戻る
        const v = t - inhaleDur - BURST
        const damp = Math.exp(-v * 4.5)
        pitch = 0.2 * damp * Math.cos(v * 14) * power
        recoil = damp * Math.cos(v * 11)
      } else {
        sneezeT = -1
      }
    }
    return { pitch, recoil, inhale, swell }
  }

  return {
    id: 'statue',
    object: root,
    // 粒子は判定が広すぎるので含めない。砕けた片は読み込み後に足す
    hitTargets,
    infoTargets: [infoPanel, plate],

    touch(count) {
      angerTarget = THREE.MathUtils.clamp((count - 1) / (MAX_ANGER_AT - 1), 0, 1)
      if (count >= 2) tracking = true
      if (phase === 'shattered') {
        hopShards()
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
      // 吸い込み中に6回目が来ても、このくしゃみで砕ける
      shatterPending ||= count >= SHATTER_AT
    },

    update(dt, elapsed) {
      anger = THREE.MathUtils.lerp(anger, angerTarget, 1 - Math.exp(-dt / 0.4))

      if (phase === 'shattered') {
        updateShards(dt)
        writeShards()
        // 砕けた直後の片は赤熱していて、だんだん冷める
        if (shardMat) {
          shardMat.emissiveIntensity = THREE.MathUtils.lerp(
            shardMat.emissiveIntensity,
            anger * 0.3,
            1 - Math.exp(-dt * 1.5),
          )
        }
        reassembleIn -= dt
        if (reassembleIn <= 0) startRewind()
      } else if (phase === 'rewinding') {
        updateRewind(dt)
        if (phase === 'rewinding') writeShards()
      }
      updateShock(dt)

      if (phase === 'intact') {
        const power = 1 + anger * 0.6
        const s = sneeze(dt, power) ?? { pitch: 0, recoil: 0, inhale: 0, swell: 0 }

        // 呼吸＋吸い込み＋砕ける前の膨らみ。戻った直後は弾む
        let pop = 0
        if (popT >= 0) {
          popT += dt
          pop = Math.exp(-popT * 6) * Math.sin(popT * 22) * 0.08
          if (popT > 1) popT = -1
        }
        const breath = Math.sin(elapsed * 1.6) * 0.004
        const swell = s.swell * 0.28
        bust.scale.set(
          BUST_SCALE * (1 + s.inhale * 0.03 + swell + pop),
          BUST_SCALE * (1 + breath + s.inhale * 0.02 + swell * 0.8 - pop),
          BUST_SCALE * (1 + s.inhale * 0.04 + swell + pop),
        )

        // 2回目以降は客の方へ体ごと向く（台座の上で回る）
        let yawTarget = 0
        if (tracking && cameraSeen) {
          root.updateWorldMatrix(true, false)
          root.worldToLocal(v1.copy(cameraWorld))
          yawTarget = THREE.MathUtils.clamp(Math.atan2(v1.x, v1.z) - HEAD_YAW, -0.5, 0.5)
        }
        yaw = THREE.MathUtils.lerp(yaw, yawTarget, 1 - Math.exp(-dt * 4))

        // 反動と怒りの震え。砕ける直前はガタガタ
        const shiver = Math.max(0, anger - 0.6) * 0.004 + s.swell * 0.02
        const tremble = Math.sin(elapsed * 47) * (0.02 * Math.max(0, anger - 0.4) + s.swell * 0.05)
        bust.position.set(
          Math.sin(elapsed * 53) * shiver,
          PEDESTAL_TOP + Math.abs(Math.sin(elapsed * 61)) * s.swell * 0.015,
          -s.recoil * 0.03 * power + Math.cos(elapsed * 47) * s.swell * 0.01,
        )
        bust.rotation.set(s.pitch, yaw, tremble, 'YXZ')

        // 顔色：怒るほど赤く、最大で脈打つ。砕ける直前は激しく点滅
        if (bustMat) {
          const pulse = anger > 0.95 ? (Math.sin(elapsed * 9) + 1) * 0.5 : 0
          const flash = s.swell > 0 ? (Math.sin(elapsed * 30) + 1) * 0.5 * s.swell : 0
          bustMat.emissiveIntensity = anger * 0.3 + pulse * 0.12 + flash * 0.8
        }
        // 目の光
        const glow = Math.min(1, Math.max(0, anger - 0.7) / 0.3 + s.swell)
        eyeGlowMat.opacity = glow
        for (const g of eyeGlows) {
          g.visible = glow > 0.01 && bustMesh !== null
          g.scale.setScalar(0.02 + 0.015 * glow + (Math.sin(elapsed * 12) + 1) * 0.003)
        }
      }

      steam(dt)
      updateParticles(dt)
    },

    dispose() {
      disposed = true
      offMode()
      if (bustMesh) bustMesh.onBeforeRender = () => {}
      for (const d of disposables) d.dispose()
    },
  }
}
