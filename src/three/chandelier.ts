// シャンデリア。真鍮の枠に、ガラスのシャンデリア（すりガラスの葉が段々に重なり、上に小さな灯りが並ぶ）。
// 天井には、円を段々に重ねた飾り（メダリオン）を付ける。
// 葉・灯りは同じ形の繰り返しなので、まとめて1回で描く（InstancedMesh）。光源は暖かい点光源を1つだけ。
import * as THREE from 'three'

/** 天井から吊り下げる長さ m（天井から一番下の飾りまで） */
const DROP = 1.75
/** 灯りの強さ（カンデラ）と届く距離 */
const LIGHT_INTENSITY = 4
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
    medallion: new THREE.MeshStandardMaterial({ color: 0x6a4a22, roughness: 0.5, metalness: 0.4 }),
  }

  // ---- 天井のメダリオン：円を段々に重ねる ----
  const rings: [number, number][] = [
    [1.3, 0.03],
    [1.0, 0.06],
    [0.72, 0.09],
    [0.42, 0.12],
  ]
  for (const [radius, depth] of rings) {
    const ring = new THREE.Mesh(track(new THREE.CylinderGeometry(radius, radius, depth, 64)), mat.medallion)
    ring.position.y = -depth / 2
    group.add(ring)
  }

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

  // ---- 光源：天井とメダリオン、まわりを暖かく照らす ----
  const light = new THREE.PointLight(LIGHT_COLOR, LIGHT_INTENSITY, LIGHT_DISTANCE, 2)
  light.position.y = -1.0
  group.add(light)

  return {
    object: group,
    dispose() {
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
