// 部屋シェル（B1）。幅16m × 奥行き11m × 高さ5m。
// 柱4本・梁・天窓・アーチ窓（右壁）・扉（奥壁）・絨毯・シャンデリア。
// 内装はクラシックなホテルのラウンジを参考にしている：濃いマホガニーの板張りと金の縁取り、金の額縁の飾りパネル、
// 暗い木と金の格天井、部屋いっぱいの深紅のカーペット、壁の燭台とテーブルランプ（壁の飾りは interior.ts、ランプは lamps.ts）。
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { ExhibitId } from '../contracts'
import { createChandelier } from './chandelier'
import { createInterior, type WallOpening } from './interior'
import { createLamps } from './lamps'
import { createLighting, type SpotPlacement, type WindowOpening } from './lighting'
import { applyWoodUV, createWoodMaterial, disposeWoodMaterial, TEDDY_TILE_HEIGHT, WOOD_TILE } from './woodTextures'
import {
  COFFER_TILE,
  createRunnerPatternTexture,
  createCofferTexture,
} from './textures'

export const ROOM = { width: 16, depth: 11, height: 5 } as const

const HW = ROOM.width / 2
const HD = ROOM.depth / 2
const H = ROOM.height

/** 柱の位置（x, z）。手前の列は展示物を半分隠す「覗く」角度を作る */
export const PILLARS: readonly (readonly [number, number])[] = [
  [-4.6, -1.8],
  [4.6, -1.8],
  [-4.6, 2.4],
  [4.6, 2.4],
]

/**
 * 右壁のアーチ窓の中心（ワールド z）。水槽をこの間に置いて窓光を受けさせる。
 * 手前の窓は右の柱2本のちょうど間にあり、光が柱の間の床に落ちる。光の筋は柱に当たらない
 */
export const WINDOW_Z: readonly number[] = [-3.9, 0.3]
/** アーチ窓の寸法（幅・長方形部分の高さ・下端の高さ） */
export const WINDOW_SIZE = { width: 1.4, rectH: 1.8, sillY: 1.2 } as const

/**
 * 展示物の置き場所（design.md §3）。position は床の上の立ち位置、focus はスポットを当てる高さの点。
 * スポットライトはここを照らす。展示物を動かすときは、ここも合わせて変える
 */
export const EXHIBIT_LAYOUT: Readonly<
  Record<ExhibitId, { position: readonly [number, number, number]; focus: readonly [number, number, number] }>
> = {
  vase: { position: [-3.5, 0, -4.4], focus: [-3.5, 0.9, -4.4] },
  dino: { position: [3.5, 0, -4.4], focus: [3.5, 1.1, -4.4] },
  statue: { position: [0, 0, 0.8], focus: [0, 1.1, 0.8] },
  painting: { position: [-7.2, 0, -0.6], focus: [-7.2, 1.7, -0.6] },
  aquarium: { position: [7.0, 0, -1.8], focus: [7.0, 1.0, -1.8] },
}

/** スポットライトの取り付け位置。展示物の真上より少し手前（客側）から当てて、正面を明るくする */
/** スポットライトの器具の口の高さ。梁の下の面（4.55m）より下に吊るして、梁に埋まらないようにする */
const SPOT_Y = 4.3
const SPOT_FROM: Readonly<Record<ExhibitId, readonly [number, number, number]>> = {
  vase: [-3.2, SPOT_Y, -2.9],
  dino: [3.2, SPOT_Y, -2.9],
  statue: [0, SPOT_Y, 2.0],
  painting: [-5.6, SPOT_Y, -0.6],
  aquarium: [5.4, SPOT_Y, -1.8],
}

/** 展示物のスポットライト（取り付け位置 → 照らす点）。埃を円錐の中で光らせるとき（src/effects/）にも使う */
export const SPOTS: readonly SpotPlacement[] = (Object.keys(EXHIBIT_LAYOUT) as ExhibitId[]).map((id) => ({
  from: SPOT_FROM[id],
  target: EXHIBIT_LAYOUT[id].focus,
}))

/** 窓の開口（ワールド座標）。光の筋と、埃を光らせる判定に使う */
export const WINDOWS: readonly WindowOpening[] = WINDOW_Z.map((centerZ) => ({
  planeX: ROOM.width / 2 - 0.02,
  centerZ,
  sillY: WINDOW_SIZE.sillY,
  width: WINDOW_SIZE.width,
  rectH: WINDOW_SIZE.rectH,
}))

/** 床の起毛の拡大率。素材（0.56m × 0.47m）を少し大きくして、離れても毛足のもこもこが見えるようにする */
const FLOOR_FABRIC_SCALE = 2.6

/** 中央の通路の絨毯の大きさ m */
const RUNNER = { width: 2.8, length: 8.7 } as const
/** 絨毯の金の模様の色と、その陰影の濃い金色（起毛の明暗を掛けて使う。リニアの値） */
const RUNNER_GOLD = new THREE.Color(0.85, 0.54, 0.17)
const RUNNER_GOLD_SHADOW = new THREE.Color(0.3, 0.16, 0.03)

/** 柱の木の色（扇窓のアーチも同じ色にそろえる） */
const PILLAR_WOOD_TINT = new THREE.Color(1.3, 1.1, 1.0)
/** 扉（奥壁の中央）の寸法 */
const DOOR = { width: 1.9, rectH: 2.4, frame: 0.18 } as const
/**
 * 扉の上の明かり取りのレンガのアーチ：くさび形のレンガの数（奇数。真ん中が要石）・アーチの厚み・
 * 要石の飛び出し・目地の幅（角度の割合）
 */
const DOOR_ARCH = { bricks: 17, thickness: 0.3, keystoneExtra: 0.12, joint: 0.08 } as const
/** 明かり取りの桟：同心円の弧（半径の割合）・放射状の桟の角度（度）・太さ m */
const TRANSOM_BARS = { arcs: [0.24, 0.62], spokes: [30, 60, 90, 120, 150], width: 0.035 } as const

/** シャンデリアの吊り元。扉の手前、奥の柱の列との間の天井（中央は天窓なので避ける） */
const CHANDELIER_AT = new THREE.Vector3(0, ROOM.height, -3.7)

/**
 * テーブルランプの置き場所 (x, z)。部屋の四隅寄り。
 * 手前の立ち位置 (0, 4.4) から展示物を見る線をさえぎらず、窓の光の筋にもかからない所
 */
const LAMP_AT: readonly (readonly [number, number])[] = [
  [-6.6, -4.5],
  [6.2, -4.9],
  [-7.0, 3.4],
  [7.0, 3.9],
]

export interface Room {
  readonly object: THREE.Group
  /** クリックを遮る物（柱など）。この向こうの展示物は触れない */
  readonly occluders: readonly THREE.Object3D[]
  openDoor(): void
  closeDoor(): void
  update(dt: number): void
  dispose(): void
}

export function createRoom(): Room {
  const group = new THREE.Group()
  group.name = 'room'
  const occluders: THREE.Object3D[] = []
  const doorPivots: THREE.Group[] = []
  let doorOpen = false
  let doorProgress = 0

  const std = (color: number, roughness: number, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness })
  const glow = (color: number, intensity: number) =>
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: color,
      emissiveIntensity: intensity,
      roughness: 0.2,
    })

  const cofferTexture = createCofferTexture()
  cofferTexture.repeat.set(ROOM.width / COFFER_TILE, ROOM.depth / COFFER_TILE)

  const mat = {
    ceiling: new THREE.MeshStandardMaterial({ map: cofferTexture, bumpMap: cofferTexture, bumpScale: 2, roughness: 0.6 }),
    gilt: std(0xb08a3e, 0.32, 0.55),
    brass: std(0xb08a3e, 0.35, 0.6),
    windowGlass: glow(0xdfeaff, 1.4),
    skylightGlass: glow(0xeef4ff, 1.6),
    transom: glow(0xffe2b0, 0.8),
    transomBar: std(0xe8dfca, 0.55),
    exit: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
  }

  // 木目（Poly Haven の素材、woodTextures.ts）
  const wood = {
    // 柱の胴（円柱。UV は横が一周 ≒ 1.8m、縦が高さ ≒ 3.9m）：縦の木目
    pillar: createWoodMaterial({ kind: 'table', repeat: [1.2, 2.6], tint: PILLAR_WOOD_TINT }),
    // 窓と扉のアーチ枠（押し出し形。UV が実寸 m）
    frame: createWoodMaterial({ kind: 'table', repeat: [1 / WOOD_TILE.table, 1 / WOOD_TILE.table], tint: 0xd8a890 }),
    // 扉のアーチ枠：柱と同じ木の色（PILLAR_WOOD_TINT）
    doorFrame: createWoodMaterial({
      kind: 'table',
      repeat: [1 / WOOD_TILE.table, 1 / WOOD_TILE.table],
      tint: PILLAR_WOOD_TINT,
    }),
    // 梁・巾木・廻り縁・窓の桟・扉の鏡板・天窓の桟など、箱の部品（applyWoodUV で木目の向きを付ける）
    part: createWoodMaterial({ kind: 'table', repeat: [1, 1], tint: 0xc89078 }),
    // 部屋いっぱいのカーペット：起毛のボア生地（Poly Haven の素材）を深い赤に染める。
    // 床の UV は 0〜1 なので、部屋の大きさ ÷ 拡大後の1枚の大きさだけ繰り返す。
    // 毛足の光沢はふんわり広く（sheenRoughness 大）、つやは無し
    floor: createWoodMaterial({
      kind: 'teddy',
      repeat: [
        ROOM.width / (WOOD_TILE.teddy * FLOOR_FABRIC_SCALE),
        ROOM.depth / (TEDDY_TILE_HEIGHT * FLOOR_FABRIC_SCALE),
      ],
      tint: 0x7a0c16,
      normalScale: 3,
      sheen: 0x5a1820,
      sheenRoughness: 0.9,
    }),
    // 中央の通路の絨毯：ベージュの起毛のボア生地（Poly Haven の素材）を、床より明るい深紅に染める。
    // 粒の大きさは床と同じ倍率。箱の上の面の UV は 0〜1 なので、絨毯の大きさ ÷ 拡大後の1枚の大きさだけ繰り返す。
    // 金の模様は applyRunnerPattern で、型の所だけ色を金に染め替える（起毛の明暗は残る）
    runner: createWoodMaterial({
      kind: 'teddyNatural',
      repeat: [RUNNER.width / (WOOD_TILE.teddyNatural * FLOOR_FABRIC_SCALE), RUNNER.length / (WOOD_TILE.teddyNatural * FLOOR_FABRIC_SCALE)],
      tint: 0xb01828,
      normalScale: 2,
      sheen: 0xa02838,
      sheenRoughness: 0.9,
    }),
    // 扉の上の扇窓のアーチ：扉の枠と同じ基本の木目。押し出し形の UV は実寸 m なので、1 ÷ 1.5m で繰り返す。
    // くさびごとに回して並べるので、木目が放射状に流れる。くさびごとの濃淡は setColorAt で掛け合わせる
    // 柱と同じ木目・色（PILLAR_WOOD_TINT）
    archWood: createWoodMaterial({
      kind: 'table',
      repeat: [1 / WOOD_TILE.table, 1 / WOOD_TILE.table],
      tint: PILLAR_WOOD_TINT,
    }),
    // 要石は少し明るい木で、アクセントに
    keystone: createWoodMaterial({
      kind: 'table',
      repeat: [1 / WOOD_TILE.table, 1 / WOOD_TILE.table],
      tint: PILLAR_WOOD_TINT.clone().multiplyScalar(1.25),
    }),
    // 扉の扉板と鏡板：マホガニー（Dark Wood）を濃い色に。UV は applyWoodUV で 2m ごとに 1 なので繰り返しは 1
    doorLeaf: createWoodMaterial({ kind: 'dark', repeat: [1, 1], tint: new THREE.Color(0.55, 0.42, 0.38) }),
    doorPanel: createWoodMaterial({ kind: 'dark', repeat: [1, 1], tint: new THREE.Color(0.42, 0.32, 0.29) }),
    // 天井の梁はやや暗く
    beam: createWoodMaterial({ kind: 'table', repeat: [1, 1], tint: 0xc08870 }),
  }
  /** 木目の向き grain を付けた形 */
  const grained = <T extends THREE.BufferGeometry>(g: T, grain: 'x' | 'y' | 'z'): T => {
    applyWoodUV(g, grain)
    return g
  }

  const mesh = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geometry, material)
    m.position.set(x, y, z)
    parent.add(m)
    return m
  }
  const rbox = (w: number, h: number, d: number, r = 0.02) =>
    new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2))

  // ---- 床・天井・絨毯 ------------------------------------------------------

  const floor = mesh(group, new THREE.PlaneGeometry(ROOM.width, ROOM.depth), wood.floor, 0, 0, 0)
  floor.rotation.x = -Math.PI / 2

  const ceiling = mesh(group, new THREE.PlaneGeometry(ROOM.width, ROOM.depth), mat.ceiling, 0, H, 0)
  ceiling.rotation.x = Math.PI / 2

  // 中央の通路の絨毯（深紅の起毛に金の模様）
  const runnerPattern = createRunnerPatternTexture(RUNNER.width, RUNNER.length)
  applyRunnerPattern(wood.runner, runnerPattern)
  const carpet = mesh(group, new THREE.BoxGeometry(RUNNER.width, 0.02, RUNNER.length), wood.runner, 0, 0.01, 0.6)
  carpet.name = 'carpet'



  // ---- 壁 -------------------------------------------------------------------
  // 壁ごとにローカル座標を持つ。原点は壁の中央下端、ローカル +z が部屋の内側、+y が上

  const walls = {
    back: wall(0, -HD, 0, ROOM.width),
    front: wall(0, HD, Math.PI, ROOM.width),
    left: wall(-HW, 0, Math.PI / 2, ROOM.depth),
    right: wall(HW, 0, -Math.PI / 2, ROOM.depth),
  }

  function wall(x: number, z: number, rotY: number, length: number): THREE.Group {
    const g = new THREE.Group()
    g.position.set(x, 0, z)
    g.rotation.y = rotY
    group.add(g)

    // 壁の地：腰壁や飾りパネルの無い所（蛇腹の上など）も木目に
    mesh(g, grained(new THREE.PlaneGeometry(length, H), 'x'), wood.beam, 0, H / 2, 0)
    // 巾木・廻り縁（腰壁・付け柱・浮き彫り・蛇腹は interior.ts）
    mesh(g, grained(rbox(length, 0.16, 0.06), 'x'), wood.part, 0, 0.08, 0.05)
    mesh(g, grained(rbox(length, 0.2, 0.16, 0.03), 'x'), wood.beam, 0, H - 0.1, 0.08)
    return g
  }

  // ---- アーチ窓（右壁）。水槽を窓の間に置いて窓光を受けさせる ------------------

  // 右壁のローカル x はワールドの +z 方向
  for (const worldZ of WINDOW_Z) archWindow(walls.right, worldZ)

  function archWindow(parent: THREE.Object3D, cx: number): void {
    const w = WINDOW_SIZE.width
    const rectH = WINDOW_SIZE.rectH
    const g = new THREE.Group()
    g.position.set(cx, WINDOW_SIZE.sillY, 0)
    parent.add(g)

    mesh(g, new THREE.ShapeGeometry(archShape(w, rectH), 32), mat.windowGlass, 0, 0, 0.015)
    mesh(g, archFrame(w, rectH, 0.14, 0.1), wood.frame, 0, 0, 0)
    // 桟（縦1・横2）
    const top = rectH + w / 2
    mesh(g, grained(new THREE.BoxGeometry(0.045, top, 0.05), 'y'), wood.part, 0, top / 2, 0.04)
    const sash = grained(new THREE.BoxGeometry(w, 0.045, 0.05), 'x')
    mesh(g, sash, wood.part, 0, rectH * 0.5, 0.04)
    mesh(g, sash, wood.part, 0, rectH, 0.04)
    // 窓台
    mesh(g, rbox(w + 0.44, 0.08, 0.24), mat.gilt, 0, -0.18, 0.1)
  }

  // ---- 扉（奥壁中央）。両開きの木扉＋半円の明かり取り -------------------------

  {
    const w = DOOR.width
    const rectH = DOOR.rectH
    const g = walls.back
    mesh(g, archFrame(w, rectH, DOOR.frame, 0.14), wood.doorFrame, 0, 0, 0)
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group()
      pivot.position.x = side * (w / 2)
      g.add(pivot)
      doorPivots.push(pivot)
      const lx = -side * (w / 4)
      const leaf = rbox(w / 2 - 0.02, rectH - 0.02, 0.07)
      applyWoodUV(leaf, 'y', WOOD_TILE.dark)
      mesh(pivot, leaf, wood.doorLeaf, lx, rectH / 2, 0.05)
      for (const py of [0.7, 1.7]) {
        const panel = rbox(w / 2 - 0.34, 0.8, 0.03, 0.01)
        applyWoodUV(panel, 'x', WOOD_TILE.dark)
        mesh(pivot, panel, wood.doorPanel, lx, py, 0.095)
      }
      mesh(pivot, new THREE.SphereGeometry(0.035, 16, 12), mat.brass, -side * (w / 2 - 0.09), 1.1, 0.12)
    }
    const transom = mesh(g, new THREE.CircleGeometry(w / 2, 32, 0, Math.PI), mat.transom, 0, rectH, 0.02)
    transom.name = 'transom'
    addTransomDecoration(g, w / 2, rectH)
  }

  const exitLight = mesh(group, new THREE.PlaneGeometry(8, 8), mat.exit, 0, 2.5, -8)
  exitLight.name = 'exit-white'

  /**
   * 明かり取りの飾り（参考写真：レンガのアーチの扇窓）。
   * - 桟：中心の小さな半円・同心円の弧・放射状の桟・下の横桟（クリーム色。まとめて1つの形）
   * - 外：くさび形の木を半円に並べ、てっぺんに要石。くさびは濃淡を控えめに交互に（まとめて1回で描く）
   */
  function addTransomDecoration(parent: THREE.Object3D, radius: number, springY: number): void {
    const bw = TRANSOM_BARS.width
    const z = 0.045
    const bars: THREE.BufferGeometry[] = []
    for (const k of TRANSOM_BARS.arcs) {
      const arc = new THREE.TorusGeometry(radius * k, bw / 2, 8, 48, Math.PI)
      arc.translate(0, springY, z)
      bars.push(arc)
    }
    for (const deg of TRANSOM_BARS.spokes) {
      const a = (deg * Math.PI) / 180
      const from = radius * TRANSOM_BARS.arcs[0]
      const len = radius - from
      const spoke = new THREE.BoxGeometry(len, bw, bw)
      spoke.translate(from + len / 2, 0, 0)
      spoke.rotateZ(a)
      spoke.translate(0, springY, z)
      bars.push(spoke)
    }
    const base = new THREE.BoxGeometry(radius * 2, bw * 1.6, bw * 1.4)
    base.translate(0, springY, z)
    bars.push(base)
    // 合わせるため、全部を位置・法線・UV だけにそろえる
    const merged = mergeGeometries(bars.map((b) => (b.index ? b.toNonIndexed() : b)))
    for (const b of bars) b.dispose()
    if (merged) {
      const m = mesh(parent, merged, mat.transomBar, 0, 0, 0)
      m.name = 'transom-bars'
    }

    // くさび形の木（角度 0 を中心にした1個の形を、回して並べる）
    const n = DOOR_ARCH.bricks
    const step = Math.PI / n
    const half = (step / 2) * (1 - DOOR_ARCH.joint)
    const r0 = radius
    const r1 = radius + DOOR_ARCH.thickness
    const wedge = (outer: number) => {
      const s = new THREE.Shape()
      s.moveTo(Math.cos(-half) * r0, Math.sin(-half) * r0)
      s.lineTo(Math.cos(-half) * outer, Math.sin(-half) * outer)
      s.absarc(0, 0, outer, -half, half, false)
      s.lineTo(Math.cos(half) * r0, Math.sin(half) * r0)
      s.absarc(0, 0, r0, half, -half, true)
      return new THREE.ExtrudeGeometry(s, {
        depth: 0.07,
        bevelEnabled: true,
        bevelSize: 0.008,
        bevelThickness: 0.008,
        bevelSegments: 1,
        curveSegments: 4,
      })
    }
    const keyIndex = (n - 1) / 2
    const bricks = new THREE.InstancedMesh(wedge(r1), wood.archWood, n - 1)
    const m4 = new THREE.Matrix4()
    // くさびの区切りが分かる程度の濃淡
    const light = new THREE.Color(1.08, 1.08, 1.08)
    const dark = new THREE.Color(0.92, 0.92, 0.92)
    let index = 0
    for (let i = 0; i < n; i++) {
      if (i === keyIndex) continue
      const a = step * (i + 0.5)
      m4.makeRotationZ(a).setPosition(0, springY, 0.13)
      bricks.setMatrixAt(index, m4)
      bricks.setColorAt(index, i % 2 === 0 ? light : dark)
      index++
    }
    bricks.name = 'transom-bricks'
    parent.add(bricks)
    // 要石：少し外へ飛び出し、手前にも出る
    const keystone = mesh(parent, wedge(r1 + DOOR_ARCH.keystoneExtra), wood.keystone, 0, springY, 0.15)
    keystone.rotation.z = Math.PI / 2
    keystone.name = 'transom-keystone'
  }

  // ---- 柱と梁 ------------------------------------------------------------------

  const beamH = 0.45
  const beamBottom = H - beamH
  const pillarParts: [THREE.BufferGeometry, THREE.Material, number][] = (() => {
    // 金の台座と柱頭（皿板・頭板）は、厚みはそのままで横にひと回り広め（付け根の円すいは元の大きさ）
    const plinthH = 0.16
    const baseH = 0.14
    const abacusH = 0.14
    const capitalH = 0.2
    const shaftBottom = plinthH + baseH
    const capitalBottom = beamBottom - abacusH - capitalH
    const shaftH = capitalBottom - shaftBottom
    return [
      [rbox(1.0, plinthH, 1.0), mat.gilt, plinthH / 2],
      [new THREE.CylinderGeometry(0.34, 0.4, baseH, 48), wood.pillar, plinthH + baseH / 2],
      // わずかに上すぼまり（エンタシス風）
      [new THREE.CylinderGeometry(0.27, 0.3, shaftH, 48), wood.pillar, shaftBottom + shaftH / 2],
      [new THREE.CylinderGeometry(0.5, 0.28, capitalH, 48), wood.pillar, capitalBottom + capitalH / 2],
      [rbox(1.04, abacusH, 1.04), mat.gilt, beamBottom - abacusH / 2],
    ]
  })()

  for (const [x, z] of PILLARS) {
    const pillar = new THREE.Group()
    pillar.name = 'pillar'
    pillar.position.set(x, 0, z)
    for (const [geometry, material, y] of pillarParts) mesh(pillar, geometry, material, 0, y, 0)
    group.add(pillar)
    occluders.push(pillar)
  }

  // 柱の列に沿って横梁、柱の上を前後に通る縦梁（格天井の骨組み）
  const zRows = [...new Set(PILLARS.map(([, z]) => z))]
  const xCols = [...new Set(PILLARS.map(([x]) => x))]
  const beamX = grained(rbox(ROOM.width, beamH, 0.38, 0.03), 'x')
  for (const z of zRows) mesh(group, beamX, wood.beam, 0, H - beamH / 2, z)
  const beamZ = grained(rbox(0.34, beamH * 0.8, ROOM.depth, 0.03), 'z')
  for (const x of xCols) mesh(group, beamZ, wood.beam, x, H - (beamH * 0.8) / 2, 0)

  // ---- 天窓（梁の間、中央） ----------------------------------------------------

  {
    const w = 4.2
    const d = 2.8
    const cz = (zRows[0] + zRows[1]) / 2
    const glass = mesh(group, new THREE.PlaneGeometry(w, d), mat.skylightGlass, 0, H - 0.01, cz)
    glass.rotation.x = Math.PI / 2
    const t = 0.16
    const depth = 0.26
    const y = H - depth / 2
    const longSide = rbox(w + t * 2, depth, t)
    const shortSide = rbox(t, depth, d)
    mesh(group, longSide, mat.gilt, 0, y, cz - d / 2 - t / 2)
    mesh(group, longSide, mat.gilt, 0, y, cz + d / 2 + t / 2)
    mesh(group, shortSide, mat.gilt, -w / 2 - t / 2, y, cz)
    mesh(group, shortSide, mat.gilt, w / 2 + t / 2, y, cz)
    const barX = grained(new THREE.BoxGeometry(w, 0.05, 0.05), 'x')
    const barZ = grained(new THREE.BoxGeometry(0.05, 0.05, d), 'z')
    for (const k of [-1, 1]) mesh(group, barX, wood.beam, 0, H - 0.04, cz + (k * d) / 6)
    for (const k of [-1, 0, 1]) mesh(group, barZ, wood.beam, (k * w) / 4, H - 0.04, cz)
  }

  // ---- 内装（interior.ts）：腰壁・付け柱・浮き彫り・蛇腹・天井の間接照明・カーテン ----------

  const windowOpening = (center: number): WallOpening => ({
    center,
    // カーテンの分も含めて空ける
    half: WINDOW_SIZE.width / 2 + 0.55,
    bottom: WINDOW_SIZE.sillY - 0.24,
    top: WINDOW_SIZE.sillY + WINDOW_SIZE.rectH + WINDOW_SIZE.width / 2 + 0.16,
  })
  const doorOpening: WallOpening = {
    center: 0,
    // レンガのアーチと要石の分も空ける
    half: DOOR.width / 2 + Math.max(DOOR.frame, DOOR_ARCH.thickness) + 0.05,
    bottom: 0,
    top: DOOR.rectH + DOOR.width / 2 + DOOR_ARCH.thickness + DOOR_ARCH.keystoneExtra + 0.04,
  }
  const interior = createInterior({
    ceilingY: H,
    walls: [
      // 奥の壁の燭台は、ドアから2本目の付け柱に左右1つずつ（ドアを挟んで対称）
      { group: walls.back, length: ROOM.width, openings: [doorOpening], sconcesNear: [-3.5, 3.5] },
      { group: walls.front, length: ROOM.width, openings: [] },
      { group: walls.left, length: ROOM.depth, openings: [] },
      // 右壁のローカル x はワールドの +z 方向
      { group: walls.right, length: ROOM.depth, openings: WINDOW_Z.map(windowOpening), curtains: true },
    ],
  })

  // ---- シャンデリア（chandelier.ts） -----------------------------------------------

  const chandelier = createChandelier(CHANDELIER_AT)
  group.add(chandelier.object)

  // ---- テーブルランプ（lamps.ts） -------------------------------------------------

  const lamps = createLamps(LAMP_AT)
  group.add(lamps.object)

  // ---- 照明（lighting.ts）。明暗と、窓の光の筋・展示物のスポット ---------------------

  const lighting = createLighting({ windows: WINDOWS, spots: SPOTS, ceilingY: H })
  group.add(lighting.object)

  return {
    object: group,
    occluders,
    openDoor() {
      doorOpen = true
    },
    closeDoor() {
      doorOpen = false
    },
    update(dt) {
      const target = doorOpen ? 1 : 0
      doorProgress += (target - doorProgress) * Math.min(1, dt * 2.8)
      for (let i = 0; i < doorPivots.length; i++) {
        doorPivots[i].rotation.y = (i === 0 ? -1 : 1) * 1.15 * doorProgress
      }
    },
    dispose() {
      lighting.dispose()
      interior.dispose()
      chandelier.dispose()
      lamps.dispose()
      // 照明・内装・シャンデリアの形は、それぞれの dispose で片づけ済み（二重に片づけても害は無い）
      const geometries = new Set<THREE.BufferGeometry>()
      group.traverse((o) => {
        if (o.parent === lighting.object || o === lighting.object) return
        if (o instanceof THREE.Mesh) geometries.add(o.geometry)
      })
      for (const g of geometries) g.dispose()
      for (const m of Object.values(mat)) m.dispose()
      for (const m of Object.values(wood)) disposeWoodMaterial(m)
      cofferTexture.dispose()
      runnerPattern.dispose()
    },
  }
}

/** 下端 y0 から高さ h の長方形の上に半円を載せたアーチ形 */
function archShape(w: number, h: number, y0 = 0): THREE.Shape {
  const s = new THREE.Shape()
  s.moveTo(-w / 2, y0)
  s.lineTo(w / 2, y0)
  s.lineTo(w / 2, h)
  s.absarc(0, h, w / 2, 0, Math.PI, false)
  s.lineTo(-w / 2, y0)
  return s
}

/** アーチの枠。幅 w の開口の外側に太さ t の縁を、奥行き depth で押し出す（面取り付き） */
function archFrame(w: number, h: number, t: number, depth: number): THREE.ExtrudeGeometry {
  const outer = archShape(w + t * 2, h, -t)
  const hole = new THREE.Path(archShape(w, h).getPoints(32).reverse())
  outer.holes.push(hole)
  return new THREE.ExtrudeGeometry(outer, {
    depth,
    curveSegments: 32,
    bevelEnabled: true,
    bevelSize: 0.015,
    bevelThickness: 0.015,
    bevelSegments: 2,
  })
}

/**
 * 絨毯の材質に金の模様を足す。型（pattern）の G の所を「濃い金 × 起毛の明るさ」（陰影）、
 * その上から R の所を「金 × 起毛の明るさ」に染め替える。
 * 型は繰り返さず絨毯全体を覆うので、繰り返し用の UV（vMapUv）ではなく元の UV で読む
 */
function applyRunnerPattern(material: THREE.MeshStandardMaterial, pattern: THREE.Texture): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRunnerPattern = { value: pattern }
    shader.uniforms.uRunnerGold = { value: RUNNER_GOLD }
    shader.uniforms.uRunnerShadow = { value: RUNNER_GOLD_SHADOW }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRunnerUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvRunnerUv = uv;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vRunnerUv;\nuniform sampler2D uRunnerPattern;\nuniform vec3 uRunnerGold;\nuniform vec3 uRunnerShadow;',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float pile = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          vec2 layers = texture2D(uRunnerPattern, vRunnerUv).rg;
          diffuseColor.rgb = mix(diffuseColor.rgb, uRunnerShadow * pile, layers.g);
          diffuseColor.rgb = mix(diffuseColor.rgb, uRunnerGold * pile * 1.25, layers.r);
        }`,
      )
  }
  material.customProgramCacheKey = () => 'runner-pattern'
}
