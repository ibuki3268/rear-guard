// 木目・布の材質（Poly Haven の CC0 素材。src/three/assets/README.md）。
// - table：基本の木目（Wood Table 001、1.5m 四方、縦にまっすぐな木目）
// - panel：壁の板張り（Dark Paneled Wood、1.4m 四方、四角い鏡板が 7 列 × 6 段）
// - cherry：漆塗りの桜材（Lacquered Cherry Wood、1m 四方、横の木目）。シャンデリアの付け根
// - teddy：起毛のボア生地（Curly Teddy Checkered、0.56m × 0.47m）。床のカーペット。
//   元の色はチェック柄なので使わず、起毛の陰影（AO）の画像を色に使って、tint で赤く染める
// - teddyNatural：ベージュの起毛のボア生地（Curly Teddy Natural、0.34m 四方）。中央の通路の絨毯。素材の色のまま
// - satin：細かい縮緬じわのサテン（Crepe Satin、0.26m 四方）。窓のカーテン
// - dark：つやのあるマホガニー（Dark Wood、2m 四方）。扉の扉板
// 画像は種類ごとに1回だけ読み込み、使う場所ごとに貼る大きさや向きを変えたテクスチャを作る。
// 読み込みは非同期。届くまでは材質の地の色で描かれ、届いた時点で木目が付く。
// 細長い部品（梁・手すりなど）は applyWoodUV で、木目が部品の長さの向きに走るよう UV を付け直してから使う。
import * as THREE from 'three'
import panelDiff from './assets/wood/dark_paneled_wood_diff_1k.jpg?url'
import panelNormal from './assets/wood/dark_paneled_wood_nor_gl_1k.jpg?url'
import panelRough from './assets/wood/dark_paneled_wood_rough_1k.jpg?url'
import tableDiff from './assets/wood/wood_table_001_diff_1k.jpg?url'
import tableNormal from './assets/wood/wood_table_001_nor_gl_1k.jpg?url'
import tableRough from './assets/wood/wood_table_001_rough_1k.jpg?url'
import cherryDiff from './assets/wood/lacquered_cherry_wood_diff_1k.jpg?url'
import cherryNormal from './assets/wood/lacquered_cherry_wood_nor_gl_1k.jpg?url'
import cherryRough from './assets/wood/lacquered_cherry_wood_rough_1k.jpg?url'
import teddyAo from './assets/fabric/curly_teddy_checkered_ao_1k.jpg?url'
import teddyNormal from './assets/fabric/curly_teddy_checkered_nor_gl_1k.jpg?url'
import teddyRough from './assets/fabric/curly_teddy_checkered_rough_1k.jpg?url'
import naturalDiff from './assets/fabric/curly_teddy_natural_diff_1k.jpg?url'
import naturalNormal from './assets/fabric/curly_teddy_natural_nor_gl_1k.jpg?url'
import naturalRough from './assets/fabric/curly_teddy_natural_rough_1k.jpg?url'
import satinDiff from './assets/fabric/crepe_satin_diff_1k.jpg?url'
import satinNormal from './assets/fabric/crepe_satin_nor_gl_1k.jpg?url'
import satinRough from './assets/fabric/crepe_satin_rough_1k.jpg?url'
import darkDiff from './assets/wood/dark_wood_diff_1k.jpg?url'
import darkNormal from './assets/wood/dark_wood_nor_gl_1k.jpg?url'
import darkRough from './assets/wood/dark_wood_rough_1k.jpg?url'

export type WoodKind = 'table' | 'panel' | 'cherry' | 'teddy' | 'teddyNatural' | 'dark' | 'satin'

/** テクスチャ1枚が表す実寸 m（横。teddy だけ縦横が違い、縦は TEDDY_TILE_HEIGHT） */
export const WOOD_TILE: Readonly<Record<WoodKind, number>> = {
  table: 1.5,
  panel: 1.4,
  cherry: 1.0,
  teddy: 0.56,
  teddyNatural: 0.34,
  satin: 0.26,
  dark: 2.0,
}
export const TEDDY_TILE_HEIGHT = 0.47

const URLS: Readonly<Record<WoodKind, { map: string; normal: string; rough: string }>> = {
  table: { map: tableDiff, normal: tableNormal, rough: tableRough },
  panel: { map: panelDiff, normal: panelNormal, rough: panelRough },
  cherry: { map: cherryDiff, normal: cherryNormal, rough: cherryRough },
  teddy: { map: teddyAo, normal: teddyNormal, rough: teddyRough },
  teddyNatural: { map: naturalDiff, normal: naturalNormal, rough: naturalRough },
  satin: { map: satinDiff, normal: satinNormal, rough: satinRough },
  dark: { map: darkDiff, normal: darkNormal, rough: darkRough },
}

export interface WoodOptions {
  readonly kind: WoodKind
  /** UV 1 あたりの繰り返し回数（横, 縦） */
  readonly repeat: readonly [number, number]
  /** 木目を 90° 回して横向きにする（横に長い手すり・蛇腹など） */
  readonly sideways?: boolean
  /** 色に掛ける色（暗くしたり赤みを足したりする）。既定は白（そのまま） */
  readonly tint?: THREE.ColorRepresentation
  /** 凹凸の強さ。既定 1 */
  readonly normalScale?: number
  /** つやの無さに掛ける値（小さいほどつやつや）。既定 1 */
  readonly roughness?: number
  /** 模様をずらす量（テクスチャ1枚を 1 として）。既定 0 */
  readonly offset?: readonly [number, number]
  /** 布の毛足の光沢（見る角度で縁が光る）の色。指定すると MeshPhysicalMaterial になる */
  readonly sheen?: THREE.ColorRepresentation
  /** 毛足の光沢の広がり（大きいほどふんわり）。既定 0.5 */
  readonly sheenRoughness?: number
}

// ---- 画像の読み込み（同じ URL は1回だけ） ----

interface ImageEntry {
  image: HTMLImageElement | null
  waiting: THREE.Texture[]
  callbacks: ((image: HTMLImageElement) => void)[]
}
const images = new Map<string, ImageEntry>()
const imageLoader = new THREE.ImageLoader()

function entryFor(url: string): ImageEntry {
  const existing = images.get(url)
  if (existing) return existing
  const created: ImageEntry = { image: null, waiting: [], callbacks: [] }
  images.set(url, created)
  imageLoader.load(
    url,
    (image) => {
      created.image = image
      for (const t of created.waiting) {
        t.image = image
        t.needsUpdate = true
      }
      for (const cb of created.callbacks) cb(image)
      created.waiting = []
      created.callbacks = []
    },
    undefined,
    () => console.warn(`[woodTextures] failed to load ${url}`),
  )
  return created
}

/** 木目の色の画像が届いたら呼ぶ（届いていればすぐ呼ぶ）。Canvas に描く模様の木の部分に使う */
export function whenWoodImage(kind: WoodKind, callback: (image: HTMLImageElement) => void): void {
  const entry = entryFor(URLS[kind].map)
  if (entry.image) callback(entry.image)
  else entry.callbacks.push(callback)
}

function textureFor(url: string, srgb: boolean): THREE.Texture {
  const texture = new THREE.Texture()
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace

  const entry = entryFor(url)
  if (entry.image) {
    texture.image = entry.image
    texture.needsUpdate = true
  } else {
    entry.waiting.push(texture)
  }
  return texture
}

/** 木目の材質を作る。片づけは disposeWoodMaterial で（テクスチャも一緒に片づける） */
export function createWoodMaterial(options: WoodOptions): THREE.MeshStandardMaterial {
  const urls = URLS[options.kind]
  const maps = {
    map: textureFor(urls.map, true),
    normalMap: textureFor(urls.normal, false),
    roughnessMap: textureFor(urls.rough, false),
  }
  for (const t of Object.values(maps)) {
    t.repeat.set(options.repeat[0], options.repeat[1])
    if (options.offset) t.offset.set(options.offset[0], options.offset[1])
    if (options.sideways) {
      t.center.set(0.5, 0.5)
      t.rotation = Math.PI / 2
    }
  }
  const scale = options.normalScale ?? 1
  const params: THREE.MeshStandardMaterialParameters = {
    ...maps,
    color: options.tint ?? 0xffffff,
    normalScale: new THREE.Vector2(scale, scale),
    roughness: options.roughness ?? 1,
  }
  if (options.sheen !== undefined) {
    return new THREE.MeshPhysicalMaterial({
      ...params,
      sheen: 1,
      sheenRoughness: options.sheenRoughness ?? 0.5,
      sheenColor: new THREE.Color(options.sheen),
    })
  }
  return new THREE.MeshStandardMaterial(params)
}

export function disposeWoodMaterial(material: THREE.MeshStandardMaterial): void {
  material.map?.dispose()
  material.normalMap?.dispose()
  material.roughnessMap?.dispose()
  material.dispose()
}

/**
 * 木目が grain の向き（形のローカル座標の軸）に走るよう、UV を実寸から付け直す。
 * 面ごとに、向いている軸を除いた2軸を使い、grain の軸を UV の縦（画像の木目の向き）にする。
 * UV は実寸 ÷ tile なので、材質は repeat [1, 1] で使う。形を動かしたあと（translate 後）に呼ぶと、部品どうしで木目がつながる
 */
export function applyWoodUV(
  geometry: THREE.BufferGeometry,
  grain: 'x' | 'y' | 'z',
  tile: number = WOOD_TILE.table,
): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  const uv = new Float32Array(pos.count * 2)
  const axes = ['x', 'y', 'z'] as const
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i)
    n.fromBufferAttribute(normal, i)
    const abs = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)]
    const facing = axes[abs.indexOf(Math.max(...abs))]
    // 縦：木目の軸（面が木目の軸を向いている＝木口のときは、残りの軸の片方）
    const along = facing === grain ? axes.find((a) => a !== facing && a !== 'y') ?? 'x' : grain
    const across = axes.find((a) => a !== facing && a !== along) ?? 'x'
    uv[i * 2] = p[across] / tile
    uv[i * 2 + 1] = p[along] / tile
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return geometry
}
