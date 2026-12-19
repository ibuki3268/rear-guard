// シャンデリア。本体は Poly Haven の Chandelier 03（CC0、src/three/assets/README.md）を読み込む。
// 天井には、円を段々に重ねた飾り（メダリオン）を付ける。光源は暖かい点光源を1つだけ。
// 読み込みは非同期。失敗したときは、手作りのガラスのシャンデリア（すりガラスの葉が段々に重なる形）を代わりに出す。
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createGlowTexture } from './textures'
import { applyWoodUV, createWoodMaterial, disposeWoodMaterial, WOOD_TILE } from './woodTextures'
import modelArm from './assets/chandelier/Chandelier_03_arm_1k.jpg?url'
import modelBin from './assets/chandelier/Chandelier_03.bin?url'
import modelDiff from './assets/chandelier/Chandelier_03_diff_1k.jpg?url'
import modelGltf from './assets/chandelier/Chandelier_03_1k.gltf?url'
import modelNormal from './assets/chandelier/Chandelier_03_nor_gl_1k.jpg?url'
import modelOpacity from './assets/chandelier/Chandelier_03_opacity_1k.jpg?url'

/**
 * glTF の中のファイル名 → Vite が配る URL。
 * glTF はファイルを相対パス（textures/... など）で指すが、Vite はファイル名にハッシュを付けて置き場所を変えるため読み替える
 */
const MODEL_FILES: Readonly<Record<string, string>> = {
  'Chandelier_03.bin': modelBin,
  'Chandelier_03_diff_1k.jpg': modelDiff,
  'Chandelier_03_nor_gl_1k.jpg': modelNormal,
  'Chandelier_03_arm_1k.jpg': modelArm,
  'Chandelier_03_opacity_1k.jpg': modelOpacity,
}
/** モデルの幅 m（元は約 0.78m。天井 5m の部屋に合わせて大きくする。吊り鎖を含むので高さではなく幅で合わせる） */
const MODEL_WIDTH = 1.8
/** モデルの上端を、天井から何 m 下げるか（メダリオンの厚みの分） */
const MODEL_TOP = -0.1
/**
 * 映す景色（環境マップ）が無いと金属は黒く見えるので、金属らしさを抑える（元の値に掛ける）
 */
const MODEL_METALNESS = 0.35

/**
 * ろうそくの先端（モデルの元の座標。吊り元が原点で下が −y）。モデルの形から調べた値。
 * 中心から約 0.35m の輪に 12 本、ガラスの火屋のすぐ上
 */
const CANDLE_TIPS: readonly (readonly [number, number, number])[] = [
  [0.071, -0.661, 0.348],
  [0.241, -0.661, 0.258],
  [-0.247, -0.661, 0.254],
  [-0.077, -0.661, 0.345],
  [0.334, -0.661, 0.115],
  [0.342, -0.661, -0.077],
  [-0.337, -0.661, -0.099],
  [-0.339, -0.661, 0.093],
  [-0.082, -0.661, -0.34],
  [-0.249, -0.661, -0.245],
  [0.254, -0.661, -0.241],
  [0.088, -0.661, -0.337],
]
/** 炎の中心を先端からどれだけ上げるか（元の座標の m） */
const FLAME_LIFT = 0.012
/** 炎：まわりのにじみと、明るい芯（大きさは画面上の m 相当） */
const FLAME_GLOW = { size: 0.7, color: new THREE.Color(0xffa040).multiplyScalar(1.0) } as const
const FLAME_CORE = { size: 0.16, color: new THREE.Color(0xfff0c0).multiplyScalar(1.8) } as const

/** 天井から吊り下げる長さ m（天井から一番下の飾りまで） */
const DROP = 1.75
/** 灯りの強さ（カンデラ）と届く距離 */
const LIGHT_INTENSITY = 7
const LIGHT_DISTANCE = 9
const LIGHT_COLOR = 0xffdcae

/** 葉の段：高さ（吊り元から下へ m）・半径・枚数・外への傾き */
const TIERS: readonly { y: number; radius: number; count: number; tilt: number; scale: number }[] = [
  { y: -0.95, radius: 0.5, count: 18, tilt: 0.55, scale: 1.0 },
  { y: -1.2, radius: 0.38, count: 14, tilt: 0.45, scale: 0.9 },
  { y: -1.42, radius: 0.25, count: 10, tilt: 0.35, scale: 0.75 },
  { y: -1.6, radius: 0.12, count: 6, tilt: 0.25, scale: 0.55 },
]
/** 上の段の灯り（チューリップ形の傘） */
const LAMPS = { y: -0.78, radius: 0.42, count: 12 } as const

export interface Chandelier {
  readonly object: THREE.Group
  dispose(): void
}

/** position は天井の吊り元（シャンデリアの中心の真上、天井の面） */
export function createChandelier(position: THREE.Vector3): Chandelier {
  const group = new THREE.Group()
  group.name = 'chandelier'
  group.position.copy(position)
  const geometries: THREE.BufferGeometry[] = []
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g)
    return g
  }

  const mat = {
    // 映す景色（環境マップ）が無いので、金属の度合いを抑えて黒くならないようにする
    chrome: new THREE.MeshStandardMaterial({ color: 0xb8913f, roughness: 0.3, metalness: 0.5 }),
    // すりガラス：自分でもほんのり光り、少し透ける
    glass: new THREE.MeshStandardMaterial({
      color: 0xe8e2d6,
      emissive: 0xffe0b0,
      emissiveIntensity: 0.3,
      roughness: 0.3,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    lamp: new THREE.MeshStandardMaterial({
      color: 0xfff6e6,
      emissive: 0xffe2b0,
      emissiveIntensity: 2.6,
      roughness: 0.3,
      side: THREE.DoubleSide,
    }),
  }

  // ---- 天井のメダリオン（付け根）：円を段々に重ねる。漆塗りの桜材（Poly Haven の素材） ----
  // 素材は暗いので明るめに補正し、漆らしくつやを強めにする
  const medallionWood = createWoodMaterial({
    kind: 'cherry',
    repeat: [1, 1],
    tint: new THREE.Color(1.7, 1.45, 1.3),
    roughness: 0.45,
  })
  const rings: [number, number][] = [
    [1.3, 0.03],
    [1.0, 0.06],
    [0.72, 0.09],
    [0.42, 0.12],
  ]
  for (const [radius, depth] of rings) {
    // UV は実寸から。どの段も同じ木目の上に並ぶ
    const geometry = applyWoodUV(new THREE.CylinderGeometry(radius, radius, depth, 64), 'x', WOOD_TILE.cherry)
    const ring = new THREE.Mesh(track(geometry), medallionWood)
    ring.position.y = -depth / 2
    group.add(ring)
  }

  // ---- 読み込みに失敗したときの代わり：手作りのガラスのシャンデリア ----
  function buildFallback(): void {
    // ---- 吊り元から本体まで ----
    const canopy = new THREE.Mesh(track(new THREE.CylinderGeometry(0.09, 0.12, 0.08, 32)), mat.chrome)
    canopy.position.y = -0.16
    group.add(canopy)
    const rodLength = 0.62
    const rod = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.018, rodLength, 12)), mat.chrome)
    rod.position.y = -0.2 - rodLength / 2
    group.add(rod)

    // 本体の芯：細い柱を数本束ねた形
    const coreTop = -0.8
    const coreBottom = -1.62
    const coreGeometry = track(new THREE.CylinderGeometry(0.012, 0.012, coreTop - coreBottom, 8))
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      const bar = new THREE.Mesh(coreGeometry, mat.chrome)
      bar.position.set(Math.cos(a) * 0.06, (coreTop + coreBottom) / 2, Math.sin(a) * 0.06)
      group.add(bar)
    }
    // 灯りを載せる受け皿
    const dish = new THREE.Mesh(track(new THREE.CylinderGeometry(0.45, 0.41, 0.025, 48)), mat.chrome)
    dish.position.y = coreTop
    group.add(dish)

    // ---- すりガラスの葉 ----
    const leafGeometry = track(leafShapeGeometry())
    const leafCount = TIERS.reduce((sum, t) => sum + t.count, 0)
    const leaves = new THREE.InstancedMesh(leafGeometry, mat.glass, leafCount)
    const m4 = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const s = new THREE.Vector3()
    const p = new THREE.Vector3()
    let index = 0
    for (const tier of TIERS) {
      for (let i = 0; i < tier.count; i++) {
        // 段ごとに半枚ずらして、重なりを互い違いにする
        const a = ((i + (index % 2) * 0.5) / tier.count) * Math.PI * 2
        p.set(Math.cos(a) * tier.radius, tier.y, Math.sin(a) * tier.radius)
        // 葉の面を外へ向け、先端を外へ反らせる
        e.set(-tier.tilt, -a + Math.PI / 2, 0, 'YXZ')
        q.setFromEuler(e)
        s.setScalar(tier.scale)
        leaves.setMatrixAt(index++, m4.compose(p, q, s))
      }
    }
    leaves.name = 'chandelier-leaves'
    group.add(leaves)

    // ---- 灯り：上の段に、上向きのチューリップ形の傘 ----
    const lampGeometry = track(
      new THREE.LatheGeometry(
        [0, 0.25, 0.5, 0.75, 1].map((t) => new THREE.Vector2(0.025 + Math.sin(t * Math.PI * 0.85) * 0.045, t * 0.13)),
        20,
      ),
    )
    const lamps = new THREE.InstancedMesh(lampGeometry, mat.lamp, LAMPS.count)
    for (let i = 0; i < LAMPS.count; i++) {
      const a = (i / LAMPS.count) * Math.PI * 2
      p.set(Math.cos(a) * LAMPS.radius, LAMPS.y, Math.sin(a) * LAMPS.radius)
      lamps.setMatrixAt(i, m4.makeTranslation(p))
    }
    lamps.name = 'chandelier-lamps'
    group.add(lamps)

    // 一番下の飾り玉
    const finial = new THREE.Mesh(track(new THREE.SphereGeometry(0.07, 24, 16)), mat.glass)
    finial.position.y = -DROP
    group.add(finial)
  }

  // ---- 本体：Poly Haven の Chandelier 03（glTF） ----
  const flameTexture = createGlowTexture()
  let disposed = false
  let model: THREE.Object3D | null = null
  loadModel()
    .then((loaded) => {
      if (disposed) {
        disposeObject(loaded)
        return
      }
      loaded.add(createFlames(flameTexture))
      fitModel(loaded)
      model = loaded
      group.add(loaded)
    })
    .catch((error: unknown) => {
      console.warn('[chandelier] failed to load the model, using the fallback', error)
      if (!disposed) buildFallback()
    })

  // ---- 光源：天井とメダリオン、まわりを暖かく照らす ----
  const light = new THREE.PointLight(LIGHT_COLOR, LIGHT_INTENSITY, LIGHT_DISTANCE, 2)
  light.position.y = -1.0
  group.add(light)

  return {
    object: group,
    dispose() {
      disposed = true
      if (model) disposeObject(model)
      flameTexture.dispose()
      disposeWoodMaterial(medallionWood)
      for (const g of geometries) g.dispose()
      for (const m of Object.values(mat)) m.dispose()
    },
  }
}

/** すりガラスの葉1枚：細長い葉の形を、縦に少し丸めたもの。原点が付け根、+y が先端（下向きに使う） */
function leafShapeGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.bezierCurveTo(0.07, -0.05, 0.075, -0.2, 0, -0.32)
  shape.bezierCurveTo(-0.075, -0.2, -0.07, -0.05, 0, 0)
  const g = new THREE.ShapeGeometry(shape, 12)
  // 縦に丸める（中央が手前に膨らむ）
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    pos.setZ(i, 0.06 - (x * x) * 6)
  }
  g.computeVertexNormals()
  return g
}

// ---- ろうそくの炎 ----

/**
 * 12 本のろうそくの炎。まわりの暖かいにじみと、白く明るい芯を、それぞれまとめて1回で描く（Points）。
 * モデルの子にするので、モデルの拡大に合わせて位置も動く
 */
function createFlames(glow: THREE.Texture): THREE.Group {
  const group = new THREE.Group()
  group.name = 'candle-flames'
  const positions = new Float32Array(CANDLE_TIPS.length * 3)
  CANDLE_TIPS.forEach(([x, y, z], i) => positions.set([x, y + FLAME_LIFT, z], i * 3))
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  for (const look of [FLAME_GLOW, FLAME_CORE]) {
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        map: glow,
        color: look.color,
        size: look.size,
        sizeAttenuation: true,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    )
    points.renderOrder = 4
    group.add(points)
  }
  return group
}

// ---- モデルの読み込み ----

function loadModel(): Promise<THREE.Object3D> {
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => {
    const name = url.split(/[/\\]/).pop() ?? url
    return MODEL_FILES[name] ?? url
  })
  return new GLTFLoader(manager).loadAsync(modelGltf).then((gltf) => {
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      const materials: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material]
      for (const m of materials) adjustMaterial(m)
    })
    return gltf.scene
  })
}

/** 重さと見え方のための調整：金属らしさを抑え、ガラスは透過（重い）をやめて半透明でほんのり光らせる */
function adjustMaterial(material: THREE.Material): void {
  if (!(material instanceof THREE.MeshStandardMaterial)) return
  material.metalness *= MODEL_METALNESS
  if (material instanceof THREE.MeshPhysicalMaterial && material.transmission > 0) {
    material.transmission = 0
    material.transparent = true
    material.opacity = 0.55
    material.depthWrite = false
    material.color.set(0xf4ece0)
    material.emissive.set(0xffd9a0)
    material.emissiveIntensity = 0.35
  }
}

/** 幅を MODEL_WIDTH にそろえ、上端を吊り元の少し下、中心を真下に合わせる */
function fitModel(model: THREE.Object3D): void {
  const box = new THREE.Box3().setFromObject(model)
  const size = box.getSize(new THREE.Vector3())
  const scale = MODEL_WIDTH / Math.max(size.x, size.z, 0.001)
  model.scale.setScalar(scale)
  const center = box.getCenter(new THREE.Vector3())
  model.position.set(-center.x * scale, MODEL_TOP - box.max.y * scale, -center.z * scale)
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.Points)) return
    o.geometry.dispose()
    const materials: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material]
    for (const m of materials) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose()
      m.dispose()
    }
  })
}
