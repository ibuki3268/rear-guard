// 木目の材質（Poly Haven の CC0 素材。src/three/assets/README.md）。
// - table：基本の木目（Wood Table 001、1.5m 四方、縦にまっすぐな木目）
// - panel：壁の板張り（Dark Paneled Wood、1.4m 四方、四角い鏡板が 7 列 × 6 段）
// 画像は種類ごとに1回だけ読み込み、使う場所ごとに貼る大きさや向きを変えたテクスチャを作る。
// 読み込みは非同期。届くまでは材質の地の色で描かれ、届いた時点で木目が付く。
import * as THREE from 'three'
import panelDiff from './assets/wood/dark_paneled_wood_diff_1k.jpg?url'
import panelNormal from './assets/wood/dark_paneled_wood_nor_gl_1k.jpg?url'
import panelRough from './assets/wood/dark_paneled_wood_rough_1k.jpg?url'
import tableDiff from './assets/wood/wood_table_001_diff_1k.jpg?url'
import tableNormal from './assets/wood/wood_table_001_nor_gl_1k.jpg?url'
import tableRough from './assets/wood/wood_table_001_rough_1k.jpg?url'

export type WoodKind = 'table' | 'panel'

/** テクスチャ1枚が表す実寸 m */
export const WOOD_TILE: Readonly<Record<WoodKind, number>> = { table: 1.5, panel: 1.4 }

const URLS: Readonly<Record<WoodKind, { map: string; normal: string; rough: string }>> = {
  table: { map: tableDiff, normal: tableNormal, rough: tableRough },
  panel: { map: panelDiff, normal: panelNormal, rough: panelRough },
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
}

// ---- 画像の読み込み（同じ URL は1回だけ） ----

interface ImageEntry {
  image: HTMLImageElement | null
  waiting: THREE.Texture[]
}
const images = new Map<string, ImageEntry>()
const imageLoader = new THREE.ImageLoader()

function textureFor(url: string, srgb: boolean): THREE.Texture {
  const texture = new THREE.Texture()
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace

  let entry = images.get(url)
  if (!entry) {
    const created: ImageEntry = { image: null, waiting: [] }
    images.set(url, created)
    entry = created
    imageLoader.load(
      url,
      (image) => {
        created.image = image
        for (const t of created.waiting) {
          t.image = image
          t.needsUpdate = true
        }
        created.waiting = []
      },
      undefined,
      () => console.warn(`[woodTextures] failed to load ${url}`),
    )
  }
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
    if (options.sideways) {
      t.center.set(0.5, 0.5)
      t.rotation = Math.PI / 2
    }
  }
  const scale = options.normalScale ?? 1
  return new THREE.MeshStandardMaterial({
    ...maps,
    color: options.tint ?? 0xffffff,
    normalScale: new THREE.Vector2(scale, scale),
    roughness: 1,
  })
}

export function disposeWoodMaterial(material: THREE.MeshStandardMaterial): void {
  material.map?.dispose()
  material.normalMap?.dispose()
  material.roughnessMap?.dispose()
  material.dispose()
}
