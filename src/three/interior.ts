// 内装（壁の飾り・天井の間接照明・カーテン）。参考：アール・デコの洋館の広間。
// - 壁：高い腰壁を木の格子パネルにし、縦の付け柱を並べる。上部は灰緑の浮き彫りの帯、天井際に木の蛇腹と歯飾り
// - 天井：ふちを間接照明でほんのり明るく
// - 窓：トープ色の厚手のカーテンと白いレース
// 窓や扉の開口は避けて貼る。描画の呼び出しを減らすため、同じ材質の板は壁ごとに1つにまとめる。
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  createReliefTexture,
  createWoodGrainTexture,
  createWoodPanelTexture,
  RELIEF_TILE,
  WOOD_PANEL_TILE,
} from './textures'

/** 壁の開口（窓・扉）。壁のローカル座標（原点は壁の中央下端、+x が壁に沿う向き） */
export interface WallOpening {
  /** 中心の x */
  readonly center: number
  /** 中心から端までの幅（枠を含む） */
  readonly half: number
  /** 下端の高さ（扉なら 0） */
  readonly bottom: number
  /** 上端の高さ（枠を含む） */
  readonly top: number
}

export interface WallSpec {
  /** 壁のグループ（ローカル +z が部屋の内側） */
  readonly group: THREE.Object3D
  readonly length: number
  readonly openings: readonly WallOpening[]
  /** この壁に窓のカーテンを掛けるか */
  readonly curtains?: boolean
}

// ---- 寸法（m） -----------------------------------------------------------------

/** 木の腰壁の上端（格子パネル2段分） */
const WAINSCOT_TOP = WOOD_PANEL_TILE.height * 2
/** 腰壁の上の手すりの高さ */
const RAIL_H = 0.08
/** 浮き彫りの帯の下端と上端 */
const RELIEF_BOTTOM = WAINSCOT_TOP + RAIL_H
const RELIEF_TOP = RELIEF_BOTTOM + RELIEF_TILE.height
/** 蛇腹（天井際の木の帯）の高さ */
const CORNICE_H = 0.2
/** 付け柱の幅・出っ張り・間隔の上限 */
const PILASTER_W = 0.3
const PILASTER_D = 0.07
const PILASTER_GAP = 2.6
/** 歯飾りの間隔 */
const DENTIL_STEP = 0.11
/** 天井の間接照明の、壁からの広がり */
const COVE_DEPTH = 1.5
const COVE_COLOR = new THREE.Color(0xffd9a0).multiplyScalar(0.22)

export interface Interior {
  dispose(): void
}

export function createInterior(options: { walls: readonly WallSpec[]; ceilingY: number }): Interior {
  const geometries: THREE.BufferGeometry[] = []
  const textures: THREE.Texture[] = []

  const panelTexture = createWoodPanelTexture()
  const grainTexture = createWoodGrainTexture()
  const reliefTexture = createReliefTexture()
  textures.push(panelTexture, grainTexture, reliefTexture)

  const mat = {
    panel: new THREE.MeshStandardMaterial({ map: panelTexture, roughness: 0.55 }),
    wood: new THREE.MeshStandardMaterial({ map: grainTexture, roughness: 0.5 }),
    relief: new THREE.MeshStandardMaterial({
      map: reliefTexture,
      bumpMap: reliefTexture,
      bumpScale: 2.5,
      roughness: 0.9,
    }),
    cove: new THREE.MeshBasicMaterial({
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
    drape: new THREE.MeshStandardMaterial({ color: 0x8c7b66, roughness: 0.85, side: THREE.DoubleSide }),
    sheer: new THREE.MeshStandardMaterial({
      color: 0xf6f2ea,
      roughness: 0.9,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb8913f, roughness: 0.35, metalness: 0.7 }),
  }

  const pilasterGeometry = new RoundedBoxGeometry(PILASTER_W, RELIEF_TOP, PILASTER_D, 2, 0.015)
  const dentilGeometry = new THREE.BoxGeometry(0.05, 0.06, 0.05)
  geometries.push(pilasterGeometry, dentilGeometry)

  for (const spec of options.walls) buildWall(spec)

  // ---- 壁1面 ----
  function buildWall({ group, length, openings, curtains }: WallSpec): void {
    const half = length / 2
    const sorted = [...openings].sort((a, b) => a.center - b.center)

    // 開口の無い区間
    const free: [number, number][] = []
    let cursor = -half
    for (const o of sorted) {
      if (o.center - o.half > cursor) free.push([cursor, o.center - o.half])
      cursor = Math.max(cursor, o.center + o.half)
    }
    if (cursor < half) free.push([cursor, half])

    const panels: THREE.BufferGeometry[] = []
    const reliefs: THREE.BufferGeometry[] = []
    const rails: THREE.BufferGeometry[] = []

    for (const [a, b] of free) {
      panels.push(tiledPlane(a, b, 0, WAINSCOT_TOP, 0.02, WOOD_PANEL_TILE))
      reliefs.push(tiledPlane(a, b, RELIEF_BOTTOM, RELIEF_TOP, 0.012, RELIEF_TILE))
      rails.push(box(a, b, WAINSCOT_TOP, WAINSCOT_TOP + RAIL_H, 0.07))
    }
    // 開口の上下：窓の下にも腰壁、窓・扉の上にも浮き彫り
    for (const o of sorted) {
      const a = o.center - o.half
      const b = o.center + o.half
      const low = Math.min(o.bottom, WAINSCOT_TOP)
      if (low > 0.1) panels.push(tiledPlane(a, b, 0, low, 0.02, WOOD_PANEL_TILE))
      const reliefFrom = Math.max(o.top + 0.04, RELIEF_BOTTOM)
      if (RELIEF_TOP - reliefFrom > 0.12) reliefs.push(tiledPlane(a, b, reliefFrom, RELIEF_TOP, 0.012, RELIEF_TILE))
    }

    addMerged(group, panels, mat.panel)
    addMerged(group, reliefs, mat.relief)
    addMerged(group, rails, mat.wood)
    // 蛇腹：浮き彫りの上を壁いっぱいに
    addMerged(group, [box(-half, half, RELIEF_TOP, RELIEF_TOP + CORNICE_H, 0.12)], mat.wood)

    // 付け柱：開口の両脇と壁の端に置き、間を PILASTER_GAP 以下で埋める
    const pilasterX: number[] = []
    for (const [a, b] of free) {
      const from = a + PILASTER_W / 2
      const to = b - PILASTER_W / 2
      if (to < from) continue
      const n = Math.max(1, Math.ceil((to - from) / PILASTER_GAP))
      for (let i = 0; i <= n; i++) pilasterX.push(from + ((to - from) * i) / n)
    }
    const pilasters = new THREE.InstancedMesh(pilasterGeometry, mat.wood, pilasterX.length)
    const m4 = new THREE.Matrix4()
    pilasterX.forEach((x, i) => pilasters.setMatrixAt(i, m4.makeTranslation(x, RELIEF_TOP / 2, 0.02 + PILASTER_D / 2)))
    pilasters.name = 'pilasters'
    group.add(pilasters)

    // 歯飾り：蛇腹の下に小さな木の歯を並べる
    const dentilCount = Math.floor(length / DENTIL_STEP)
    const dentils = new THREE.InstancedMesh(dentilGeometry, mat.wood, dentilCount)
    for (let i = 0; i < dentilCount; i++) {
      dentils.setMatrixAt(i, m4.makeTranslation(-half + (i + 0.5) * DENTIL_STEP, RELIEF_TOP - 0.03, 0.1))
    }
    dentils.name = 'dentils'
    group.add(dentils)

    // 天井の間接照明：壁際が一番明るく、部屋の内側へ消えていく
    const cove = new THREE.Mesh(coveGeometry(length, options.ceilingY), mat.cove)
    cove.name = 'cove-glow'
    cove.renderOrder = 1
    geometries.push(cove.geometry)
    group.add(cove)

    if (curtains) for (const o of sorted) if (o.bottom > 0) addCurtains(group, o)
  }

  // ---- 窓のカーテン ----
  function addCurtains(group: THREE.Object3D, o: WallOpening): void {
    const rodY = o.top + 0.18
    const z = 0.27
    for (const side of [-1, 1]) {
      // 厚手のカーテン：窓枠の外側に、ひだを寄せて垂らす。腰の高さで束ねて少しくびれる
      const drape = new THREE.Mesh(curtainGeometry(0.6, rodY, 7, 0.05, 1.25), mat.drape)
      drape.position.set(o.center + side * (o.half + 0.18), 0, z)
      group.add(drape)
      geometries.push(drape.geometry)
      // レース：厚手のカーテンの内側に、窓枠へ少しかかるように
      const sheer = new THREE.Mesh(curtainGeometry(0.34, rodY - 0.05, 9, 0.025, 1.4), mat.sheer)
      sheer.position.set(o.center + side * (o.half - 0.08), 0, z - 0.04)
      sheer.renderOrder = 3
      group.add(sheer)
      geometries.push(sheer.geometry)
      // 房飾り（タッセル）
      const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 12), mat.brass)
      tassel.position.set(o.center + side * (o.half + 0.18), 1.18, z + 0.08)
      tassel.rotation.x = Math.PI
      group.add(tassel)
      geometries.push(tassel.geometry)
    }
    // カーテンレール（真鍮）
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, o.half * 2 + 1.0, 16), mat.brass)
    rod.rotation.z = Math.PI / 2
    rod.position.set(o.center, rodY, z + 0.02)
    group.add(rod)
    geometries.push(rod.geometry)
  }

  function addMerged(group: THREE.Object3D, parts: THREE.BufferGeometry[], material: THREE.Material): void {
    if (parts.length === 0) return
    const merged = mergeGeometries(parts)
    for (const p of parts) p.dispose()
    if (!merged) return
    geometries.push(merged)
    group.add(new THREE.Mesh(merged, material))
  }

  return {
    dispose() {
      for (const g of geometries) g.dispose()
      for (const t of textures) t.dispose()
      for (const m of Object.values(mat)) m.dispose()
    },
  }
}

// ---- 形 ------------------------------------------------------------------------

/**
 * 壁に貼る板（+z 向き）。UV を実寸÷タイルの大きさにして、区間が分かれても模様がつながるようにする
 */
function tiledPlane(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z: number,
  tile: { readonly width: number; readonly height: number },
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z], 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  g.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(
      [x0 / tile.width, y0 / tile.height, x1 / tile.width, y0 / tile.height, x1 / tile.width, y1 / tile.height, x0 / tile.width, y1 / tile.height],
      2,
    ),
  )
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}

/** 壁に沿った横長の箱（手すり・蛇腹）。奥行き depth、壁の面から手前へ出る */
function box(x0: number, x1: number, y0: number, y1: number, depth: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, depth)
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, depth / 2)
  return g
}

/** 天井の間接照明の板。壁際（z=0.15）が明るく、COVE_DEPTH 先で消える。下向き */
function coveGeometry(length: number, ceilingY: number): THREE.BufferGeometry {
  const half = length / 2
  const y = ceilingY - 0.006
  const z0 = 0.15
  const z1 = COVE_DEPTH
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-half, y, z0, half, y, z0, half, y, z1, -half, y, z1], 3))
  const c = COVE_COLOR
  g.setAttribute('color', new THREE.Float32BufferAttribute([c.r, c.g, c.b, c.r, c.g, c.b, 0, 0, 0, 0, 0, 0], 3))
  // 下から見える向き
  g.setIndex([0, 2, 1, 0, 3, 2])
  return g
}

/**
 * カーテン1枚。上端 height から床まで垂れ、横に folds 個のひだ。
 * tieY の高さで束ねたように幅が細くなり、その下で少し広がる。原点は下端の中央、+z 向き
 */
function curtainGeometry(width: number, height: number, folds: number, depth: number, tieY: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, height, folds * 6, 24)
  g.translate(0, height / 2, 0)
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const u = x / width + 0.5
    // 束ねた所が一番細い
    const pinch = y < tieY ? 0.62 + 0.3 * ((tieY - y) / tieY) : 0.62 + 0.38 * Math.min(1, (y - tieY) / (height - tieY))
    pos.setX(i, x * pinch)
    pos.setZ(i, Math.sin(u * Math.PI * 2 * folds) * depth * (0.6 + 0.4 * pinch))
  }
  g.computeVertexNormals()
  return g
}
