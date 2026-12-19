// 内装（壁の飾り・壁の燭台・天井の間接照明・カーテン）。参考：クラシックなホテルのラウンジ。
// - 壁：高い腰壁をマホガニーの格子パネルにし、縦の付け柱を並べる。上部は金の額縁の飾りパネル、天井際に木の蛇腹と金の歯飾り
// - 燭台：付け柱に1本おきに、真鍮の腕と小さな傘。光源は増やさず、傘を光らせ、壁に光のにじみを描く
// - 天井：ふちを間接照明でほんのり明るく
// - 窓：金茶の厚手のカーテンとレース、上部に布を波打たせたスワッグ
// 窓や扉の開口は避けて貼る。描画の呼び出しを減らすため、同じ材質の板は壁ごとに1つにまとめる。
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createGlowTexture, createUpperPanelTexture, UPPER_PANEL_TILE } from './textures'
import { applyWoodUV, createWoodMaterial, disposeWoodMaterial, WOOD_TILE } from './woodTextures'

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
  /**
   * 燭台を付けたい位置（壁のローカル x）。それぞれ、いちばん近い付け柱に付ける。
   * 省略すると、付け柱に1本おき（端の付け柱は避ける）
   */
  readonly sconcesNear?: readonly number[]
}

// ---- 寸法（m） -----------------------------------------------------------------

/**
 * 腰壁の板張りの木目1枚を貼る大きさ。素材の実寸（1.4m）の 2 倍。
 * 鏡板は1枚に 6 段あるので、1段 約0.47m
 */
const PANEL_SIZE = WOOD_TILE.panel * 2
const PANEL_TILE = { width: PANEL_SIZE, height: PANEL_SIZE } as const
/** 腰壁の上端。鏡板 6 段分（2.8m）で、段の切れ目にそろえる */
const WAINSCOT_TOP = (PANEL_SIZE / 6) * 6
/** 腰壁の上の手すりの高さ */
const RAIL_H = 0.08
/** 飾りパネルの帯の下端と上端 */
const RELIEF_BOTTOM = WAINSCOT_TOP + RAIL_H
const RELIEF_TOP = RELIEF_BOTTOM + UPPER_PANEL_TILE.height
/** 蛇腹（天井際の木の帯）の高さ */
const CORNICE_H = 0.2
/** 付け柱の幅・出っ張り・間隔の上限 */
const PILASTER_W = 0.3
const PILASTER_D = 0.07
const PILASTER_GAP = 2.6
/** 歯飾りの間隔 */
const DENTIL_STEP = 0.11
/** 天井の間接照明の、壁からの広がり m。広いと、梁や柱の間に白いもやの四角が見えるので細くする */
const COVE_DEPTH = 0.6
/** 間接照明の色と明るさ（壁ぎわ）。加算なので、強いと暗い天井の上で白っぽい灰色に見える。弱く暖かく */
const COVE_COLOR = new THREE.Color(0xffa04a).multiplyScalar(0.055)
/** 壁から内側へ消えていく段数（なめらかに薄れるように分ける） */
const COVE_STEPS = 6
/** 壁の燭台：付け柱のこの高さに付ける。光のにじみの大きさと明るさ */
const SCONCE_Y = 2.35
const SCONCE_GLOW_SIZE = 1.5
const SCONCE_GLOW_COLOR = new THREE.Color(0xffb866).multiplyScalar(0.75)

export interface Interior {
  dispose(): void
}

export function createInterior(options: { walls: readonly WallSpec[]; ceilingY: number }): Interior {
  const geometries: THREE.BufferGeometry[] = []
  const textures: THREE.Texture[] = []

  const upperTexture = createUpperPanelTexture()
  const glowTexture = createGlowTexture()
  textures.push(upperTexture, glowTexture)

  // 木目（Poly Haven の素材）。UV は実寸から（腰壁は tiledPlane、箱は applyWoodUV）
  const wood = {
    // 腰壁の板張り
    panel: createWoodMaterial({ kind: 'panel', repeat: [1, 1], tint: new THREE.Color(1.5, 1.35, 1.25) }),
    // 付け柱：縦の木目
    pilaster: createWoodMaterial({ kind: 'table', repeat: [1, 1], tint: 0xd8a890 }),
    // 手すり・蛇腹：横の木目
    trim: createWoodMaterial({ kind: 'table', repeat: [1, 1], tint: 0xc89078 }),
    // カーテン：金茶のサテン（Crepe Satin）。UV は布の実寸 ÷ 0.26m（fabricUV）。見る角度でつやが出る
    drape: createWoodMaterial({
      kind: 'satin',
      repeat: [1, 1],
      tint: new THREE.Color(0.7, 0.62, 0.45),
      sheen: new THREE.Color(0xe0b060),
      sheenRoughness: 0.4,
    }),
  }
  wood.drape.side = THREE.DoubleSide

  const mat = {
    relief: new THREE.MeshStandardMaterial({
      map: upperTexture,
      bumpMap: upperTexture,
      bumpScale: 1.5,
      roughness: 0.7,
    }),
    cove: new THREE.MeshBasicMaterial({
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
    sheer: new THREE.MeshStandardMaterial({
      color: 0xf6f2ea,
      roughness: 0.9,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb8913f, roughness: 0.35, metalness: 0.5 }),
    sconceShade: new THREE.MeshStandardMaterial({
      color: 0xfff0d8,
      emissive: 0xffc880,
      emissiveIntensity: 1.6,
      roughness: 0.6,
      side: THREE.DoubleSide,
    }),
    sconceGlow: new THREE.MeshBasicMaterial({
      map: glowTexture,
      color: SCONCE_GLOW_COLOR,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  }

  const pilasterGeometry = applyWoodUV(new RoundedBoxGeometry(PILASTER_W, RELIEF_TOP, PILASTER_D, 2, 0.015), 'y')
  const dentilGeometry = new THREE.BoxGeometry(0.05, 0.06, 0.05)
  // 燭台：壁の板・腕・傘（下すぼまりの円すい台）・光のにじみ
  const sconcePlateGeometry = new THREE.CylinderGeometry(0.06, 0.06, 0.02, 20).rotateX(Math.PI / 2)
  const sconceArmGeometry = new THREE.CylinderGeometry(0.012, 0.012, 0.26, 8).rotateX(Math.PI / 2)
  const sconceShadeGeometry = new THREE.CylinderGeometry(0.07, 0.11, 0.16, 20, 1, true)
  const sconceGlowGeometry = new THREE.PlaneGeometry(SCONCE_GLOW_SIZE, SCONCE_GLOW_SIZE)
  geometries.push(pilasterGeometry, dentilGeometry, sconcePlateGeometry, sconceArmGeometry, sconceShadeGeometry, sconceGlowGeometry)
  const sconceX: { group: THREE.Object3D; x: number }[] = []

  for (const spec of options.walls) buildWall(spec)

  // ---- 壁1面 ----
  function buildWall({ group, length, openings, curtains, sconcesNear }: WallSpec): void {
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
      panels.push(tiledPlane(a, b, 0, WAINSCOT_TOP, 0.02, PANEL_TILE))
      reliefs.push(tiledPlane(a, b, RELIEF_BOTTOM, RELIEF_TOP, 0.012, UPPER_PANEL_TILE))
      rails.push(box(a, b, WAINSCOT_TOP, WAINSCOT_TOP + RAIL_H, 0.07))
    }
    // 開口の上下：窓の下にも腰壁、窓・扉の上にも浮き彫り
    for (const o of sorted) {
      const a = o.center - o.half
      const b = o.center + o.half
      const low = Math.min(o.bottom, WAINSCOT_TOP)
      if (low > 0.1) panels.push(tiledPlane(a, b, 0, low, 0.02, PANEL_TILE))
      const reliefFrom = Math.max(o.top + 0.04, RELIEF_BOTTOM)
      if (RELIEF_TOP - reliefFrom > 0.12) reliefs.push(tiledPlane(a, b, reliefFrom, RELIEF_TOP, 0.012, UPPER_PANEL_TILE))
    }

    addMerged(group, panels, wood.panel)
    addMerged(group, reliefs, mat.relief)
    addMerged(group, rails, wood.trim)
    // 蛇腹：浮き彫りの上を壁いっぱいに
    addMerged(group, [box(-half, half, RELIEF_TOP, RELIEF_TOP + CORNICE_H, 0.12)], wood.trim)

    // 付け柱：開口の両脇と壁の端に置き、間を PILASTER_GAP 以下で埋める
    const pilasterX: number[] = []
    for (const [a, b] of free) {
      const from = a + PILASTER_W / 2
      const to = b - PILASTER_W / 2
      if (to < from) continue
      const n = Math.max(1, Math.ceil((to - from) / PILASTER_GAP))
      for (let i = 0; i <= n; i++) pilasterX.push(from + ((to - from) * i) / n)
    }
    const pilasters = new THREE.InstancedMesh(pilasterGeometry, wood.pilaster, pilasterX.length)
    const m4 = new THREE.Matrix4()
    pilasterX.forEach((x, i) => pilasters.setMatrixAt(i, m4.makeTranslation(x, RELIEF_TOP / 2, 0.02 + PILASTER_D / 2)))
    pilasters.name = 'pilasters'
    group.add(pilasters)
    // カーテン（厚手の布は窓の脇 o.half + 0.18 を中心に幅 0.6m）に埋まる付け柱には燭台を付けない
    const inCurtain = (x: number) =>
      !!curtains && sorted.some((o) => o.bottom > 0 && Math.abs(x - o.center) < o.half + 0.18 + 0.3 + 0.15)
    if (sconcesNear) {
      // 指定の位置に一番近い付け柱
      for (const want of sconcesNear) {
        let best: number | null = null
        for (const x of pilasterX) if (best === null || Math.abs(x - want) < Math.abs(best - want)) best = x
        if (best !== null && !inCurtain(best)) sconceX.push({ group, x: best })
      }
    } else {
      // 燭台は1本おき（端の付け柱は避ける）
      pilasterX.forEach((x, i) => {
        if (i % 2 === 1 && Math.abs(x) < half - 0.5 && !inCurtain(x)) sconceX.push({ group, x })
      })
    }

    // 歯飾り：蛇腹の下に小さな木の歯を並べる
    const dentilCount = Math.floor(length / DENTIL_STEP)
    const dentils = new THREE.InstancedMesh(dentilGeometry, mat.brass, dentilCount)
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

  addSconces()

  // ---- 壁の燭台：全部の壁の分をまとめて、部品ごとに1回で描く ----
  function addSconces(): void {
    const n = sconceX.length
    if (n === 0) return
    const parent = sconceX[0].group.parent
    if (!parent) return
    const parts = {
      plate: new THREE.InstancedMesh(sconcePlateGeometry, mat.brass, n),
      arm: new THREE.InstancedMesh(sconceArmGeometry, mat.brass, n),
      shade: new THREE.InstancedMesh(sconceShadeGeometry, mat.sconceShade, n),
      glow: new THREE.InstancedMesh(sconceGlowGeometry, mat.sconceGlow, n),
    }
    const local = new THREE.Matrix4()
    const world = new THREE.Matrix4()
    const surface = 0.02 + PILASTER_D
    sconceX.forEach(({ group, x }, i) => {
      group.updateMatrix()
      const set = (mesh: THREE.InstancedMesh, y: number, z: number) => {
        local.makeTranslation(x, y, z)
        world.multiplyMatrices(group.matrix, local)
        mesh.setMatrixAt(i, world)
      }
      set(parts.plate, SCONCE_Y, surface + 0.01)
      set(parts.arm, SCONCE_Y, surface + 0.13)
      set(parts.shade, SCONCE_Y + 0.06, surface + 0.26)
      // にじみは付け柱の面のすぐ手前、傘より少し上を中心に
      set(parts.glow, SCONCE_Y + 0.15, surface + 0.005)
    })
    parts.glow.renderOrder = 2
    for (const [name, mesh] of Object.entries(parts)) {
      mesh.name = `sconce-${name}`
      parent.add(mesh)
    }
  }

  // ---- 窓のカーテン ----
  function addCurtains(group: THREE.Object3D, o: WallOpening): void {
    const rodY = o.top + 0.18
    const z = 0.27
    for (const side of [-1, 1]) {
      // 厚手のカーテン：窓枠の外側に、ひだを寄せて垂らす。腰の高さで束ねて少しくびれる
      const drape = new THREE.Mesh(fabricUV(curtainGeometry(0.6, rodY, 7, 0.05, 1.25), 0.6, rodY), wood.drape)
      drape.position.set(o.center + side * (o.half + 0.18), 0, z)
      group.add(drape)
      geometries.push(drape.geometry)
      // レース：厚手のカーテンの内側に、窓枠へ少しかかるように
      const sheer = new THREE.Mesh(curtainGeometry(0.34, rodY - 0.05, 9, 0.025, 1.4), mat.sheer)
      sheer.position.set(o.center + side * (o.half - 0.08), 0, z - 0.04)
      sheer.renderOrder = 3
      group.add(sheer)
      geometries.push(sheer.geometry)
    }
    // スワッグ：窓の上部に、布を2つの弧で波打たせて掛ける
    const swagWidth = o.half * 2 + 0.7
    const swag = new THREE.Mesh(fabricUV(swagGeometry(swagWidth, 0.75, 0.32), swagWidth, 0.75), wood.drape)
    swag.position.set(o.center, rodY + 0.05, z + 0.06)
    group.add(swag)
    geometries.push(swag.geometry)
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
      for (const m of Object.values(wood)) disposeWoodMaterial(m)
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
  // 横の木目。動かしたあとに付けるので、区間が分かれても木目がつながる
  return applyWoodUV(g, 'x')
}

/** 天井の間接照明の板。壁際（z=0.15）が明るく、COVE_DEPTH 先で消える。下向き */
function coveGeometry(length: number, ceilingY: number): THREE.BufferGeometry {
  const half = length / 2
  const y = ceilingY - 0.006
  const z0 = 0.15
  const z1 = COVE_DEPTH
  const c = COVE_COLOR
  const position: number[] = []
  const color: number[] = []
  const index: number[] = []
  for (let k = 0; k <= COVE_STEPS; k++) {
    const t = k / COVE_STEPS // 0 = 壁ぎわ、1 = 内側のふち
    const z = z0 + (z1 - z0) * t
    // 2乗で、壁ぎわから早めに薄れ、内側のふちは目立たずに消える
    const a = (1 - t) * (1 - t)
    position.push(-half, y, z, half, y, z)
    color.push(c.r * a, c.g * a, c.b * a, c.r * a, c.g * a, c.b * a)
    if (k > 0) {
      const i = k * 2
      // 下から見える向き
      index.push(i - 2, i - 1, i + 1, i - 2, i + 1, i)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
  g.setIndex(index)
  return g
}

/** 0〜1 の UV を、布の実寸（幅・高さ m）÷ サテンの1枚の大きさに引き伸ばす */
function fabricUV(g: THREE.BufferGeometry, width: number, height: number): THREE.BufferGeometry {
  const uv = g.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) * width) / WOOD_TILE.satin, (uv.getY(i) * height) / WOOD_TILE.satin)
  }
  return g
}

/**
 * スワッグ（窓上の飾り布）。幅 width、上端が原点、下へ垂れる。2つの弧の形にたるみ、横向きのひだが入る
 */
function swagGeometry(width: number, height: number, sag: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, 1, 48, 12)
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const v = pos.getY(i) + 0.5 // 0 が下端、1 が上端
    const u = x / width + 0.5
    // 弧の真ん中ほど深く垂れる。両端と中央は浅い
    const drop = height - sag + sag * Math.abs(Math.sin(u * Math.PI * 2))
    const y = -(1 - v) * drop
    pos.setY(i, y)
    // 横向きのひだと、布のふくらみ
    pos.setZ(i, Math.sin((1 - v) * Math.PI * 5) * 0.025 + Math.sin(u * Math.PI * 2) ** 2 * 0.08 * (1 - v))
  }
  g.computeVertexNormals()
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
