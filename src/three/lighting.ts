// 照明（B6）。明暗をつけて、展示物を主役に見せる。
// - 部屋全体の光は弱めにして、壁際と隅に暗がりを残す
// - 右の窓から暖かい日差し。光の筋（半透明の帯）と、床に落ちる窓の形の日だまり
// - 展示物ごとに天井からスポットライト。うっすら見える光の円錐つき
// 影は使わない（renderer の設定が要り、重いときに最初に削る対象のため）。
import * as THREE from 'three'

/** 窓の開口。ワールド座標。右壁（+x）の内側の面にある前提 */
export interface WindowOpening {
  /** 窓ガラスの面の x */
  readonly planeX: number
  /** 窓の中心の z */
  readonly centerZ: number
  /** 窓の下端の高さ */
  readonly sillY: number
  readonly width: number
  /** 長方形部分の高さ。この上に半円が載る */
  readonly rectH: number
}

/** スポットライト1つ。from から target を照らす */
export interface SpotPlacement {
  readonly from: readonly [number, number, number]
  readonly target: readonly [number, number, number]
}

/**
 * 日差しの向き（光が進む向き、正規化済み）。右上の窓の外から、左下へ差し込む。
 * 埃を光の筋の中で光らせるとき（src/effects/）にも使う
 */
export const SUN_DIRECTION: readonly [number, number, number] = (() => {
  const v = new THREE.Vector3(-12, -7, 0.5).normalize()
  return [v.x, v.y, v.z] as const
})()

// ---- 明るさ（暗くならないことを最優先に、ここで調整する） ------------------------------

/** 部屋全体のやわらかい光。下げるほど明暗が強くなる */
const AMBIENT_INTENSITY = 0.42
const AMBIENT_SKY = 0xffe2c0
const AMBIENT_GROUND = 0x3a1a10
/** 窓からの日差し */
const SUN_INTENSITY = 0.9
const SUN_COLOR = 0xffdcae
/** 天窓からの光（上から、少し青白い） */
const SKY_INTENSITY = 0.25
const SKY_COLOR = 0xdfe8ff
/** 展示物のスポットライト（カンデラ） */
const SPOT_INTENSITY = 55
const SPOT_COLOR = 0xfff0d6
/** スポットの広がり（半角、ラジアン）。埃を円錐の中で光らせるとき（src/effects/）にも使う */
export const SPOT_ANGLE = 0.36
/** スポットのふちのぼかし */
const SPOT_PENUMBRA = 0.6

/** 光の筋の濃さ */
const SHAFT_INTENSITY = 0.24
/** 床の日だまりの明るさ */
const PATCH_COLOR = new THREE.Color(0xffc88a).multiplyScalar(0.07)
/** スポットの光の円錐の濃さ */
const CONE_INTENSITY = 0.07

export interface Lighting {
  readonly object: THREE.Group
  dispose(): void
}

export function createLighting(options: {
  windows: readonly WindowOpening[]
  spots: readonly SpotPlacement[]
}): Lighting {
  const group = new THREE.Group()
  group.name = 'lighting'
  const geometries: THREE.BufferGeometry[] = []
  const sunDir = new THREE.Vector3(...SUN_DIRECTION)

  // ---- 光源 ----
  group.add(new THREE.HemisphereLight(AMBIENT_SKY, AMBIENT_GROUND, AMBIENT_INTENSITY))

  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY)
  sun.position.copy(sunDir).multiplyScalar(-14)
  group.add(sun, sun.target)

  const sky = new THREE.DirectionalLight(SKY_COLOR, SKY_INTENSITY)
  sky.position.set(0, 10, -0.5)
  group.add(sky, sky.target)

  // ---- 窓からの光の筋と日だまり ----
  const shaftMaterial = createGlowMaterial(new THREE.Color(SUN_COLOR), SHAFT_INTENSITY, 1.6)
  const patchMaterial = new THREE.MeshBasicMaterial({
    color: PATCH_COLOR,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  })

  for (const opening of options.windows) {
    const outline = windowOutline(opening)
    // 窓の各点から日差しの向きへ進んで、床（y=0）に当たる点
    const landing = outline.map((p) => p.clone().addScaledVector(sunDir, p.y / -sunDir.y))

    const shaft = new THREE.Mesh(shaftGeometry(outline, landing), shaftMaterial)
    shaft.name = 'sun-shaft'
    shaft.renderOrder = 2
    geometries.push(shaft.geometry)
    group.add(shaft)

    // 日だまり：着地点をつないだ形を床に貼る。ShapeGeometry は XY 平面なので寝かせる
    const shape = new THREE.Shape(landing.map((p) => new THREE.Vector2(p.x, -p.z)))
    const patch = new THREE.Mesh(new THREE.ShapeGeometry(shape), patchMaterial)
    patch.name = 'sun-patch'
    patch.rotation.x = -Math.PI / 2
    patch.position.y = 0.002
    patch.renderOrder = 1
    geometries.push(patch.geometry)
    group.add(patch)
  }

  // ---- 展示物のスポットライトと光の円錐 ----
  const coneMaterial = createGlowMaterial(new THREE.Color(SPOT_COLOR), CONE_INTENSITY, 2)
  const down = new THREE.Vector3(0, -1, 0)

  for (const { from, target } of options.spots) {
    const fromV = new THREE.Vector3(...from)
    const targetV = new THREE.Vector3(...target)
    const distance = fromV.distanceTo(targetV)

    const spot = new THREE.SpotLight(SPOT_COLOR, SPOT_INTENSITY, distance * 2.2, SPOT_ANGLE, SPOT_PENUMBRA, 2)
    spot.position.copy(fromV)
    spot.target.position.copy(targetV)
    group.add(spot, spot.target)

    // 円錐は対象の少し手前まで。根元が一番濃く、先へ行くほど消える
    const height = distance * 0.95
    const cone = new THREE.Mesh(coneGeometry(Math.tan(SPOT_ANGLE) * height, height), coneMaterial)
    cone.name = 'spot-cone'
    cone.position.copy(fromV)
    cone.quaternion.setFromUnitVectors(down, targetV.clone().sub(fromV).normalize())
    cone.renderOrder = 2
    geometries.push(cone.geometry)
    group.add(cone)
  }

  return {
    object: group,
    dispose() {
      for (const g of geometries) g.dispose()
      shaftMaterial.dispose()
      patchMaterial.dispose()
      coneMaterial.dispose()
    },
  }
}

// ---- 形 ------------------------------------------------------------------------

/** 窓の輪郭（長方形＋半円）を、ワールド座標の点の並びで返す */
function windowOutline(o: WindowOpening): THREE.Vector3[] {
  const points: THREE.Vector3[] = []
  const half = o.width / 2
  const top = o.sillY + o.rectH
  // 右壁の内側から見て、z が増える向きに一周する
  points.push(new THREE.Vector3(o.planeX, o.sillY, o.centerZ - half))
  points.push(new THREE.Vector3(o.planeX, o.sillY, o.centerZ + half))
  points.push(new THREE.Vector3(o.planeX, top, o.centerZ + half))
  const arcSegments = 16
  for (let i = 1; i < arcSegments; i++) {
    const a = (i / arcSegments) * Math.PI
    points.push(new THREE.Vector3(o.planeX, top + Math.sin(a) * half, o.centerZ + Math.cos(a) * half))
  }
  points.push(new THREE.Vector3(o.planeX, top, o.centerZ - half))
  return points
}

/**
 * 光の筋：窓の輪郭と床の着地点をつなぐ筒（側面だけ）。
 * 頂点ごとの濃さ（glow）は窓側で 1、床側で 0.35。面ごとに頂点を分けて、向きを正しく出す
 */
function shaftGeometry(near: THREE.Vector3[], far: THREE.Vector3[]): THREE.BufferGeometry {
  const positions: number[] = []
  const glow: number[] = []
  const n = near.length
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const quad = [near[i], near[j], far[j], near[i], far[j], far[i]]
    const strength = [1, 1, 0.35, 1, 0.35, 0.35]
    for (let k = 0; k < 6; k++) {
      positions.push(quad[k].x, quad[k].y, quad[k].z)
      glow.push(strength[k])
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1))
  geometry.computeVertexNormals()
  return geometry
}

/** スポットの光の円錐。頂点（光源）が原点で、-y 方向へ広がる。濃さは根元 1 → 先 0 */
function coneGeometry(radius: number, height: number): THREE.BufferGeometry {
  const geometry = new THREE.ConeGeometry(radius, height, 40, 1, true)
  geometry.translate(0, -height / 2, 0)
  const pos = geometry.getAttribute('position')
  const glow = new Float32Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    const t = 1 + pos.getY(i) / height // 1 = 根元、0 = 先
    glow[i] = t * t
  }
  geometry.setAttribute('glow', new THREE.BufferAttribute(glow, 1))
  return geometry
}

/**
 * 光の筋・円錐の材質。加算合成で、正面から見るほど濃く、ふち（視線と平行な面）ほど薄くする。
 * これで板の縁がくっきり見えず、空気中の光のように見える
 */
function createGlowMaterial(color: THREE.Color, intensity: number, edgeSoftness: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      color: { value: color },
      intensity: { value: intensity },
      softness: { value: edgeSoftness },
    },
    vertexShader: /* glsl */ `
      attribute float glow;
      varying float vGlow;
      varying vec3 vNormalW;
      varying vec3 vViewW;
      void main() {
        vGlow = glow;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewW = cameraPosition - world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float intensity;
      uniform float softness;
      varying float vGlow;
      varying vec3 vNormalW;
      varying vec3 vViewW;
      void main() {
        float facing = abs(dot(normalize(vNormalW), normalize(vViewW)));
        float a = vGlow * intensity * pow(facing, softness);
        gl_FragColor = vec4(color * a, 1.0);
      }
    `,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  })
}
