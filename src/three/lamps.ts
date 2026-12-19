// テーブルランプ。参考：クラシックなホテルのラウンジ（暗い木の台の上に、金色の壺形の台と、ひだのあるクリーム色の傘）。
// 暗い部屋の中で、ランプのまわりだけが暖かく明るい「光だまり」を作る。
// 光源はランプ1台に点光源1つ（影なし）。台数を増やすと重くなるので、置き場所は room.ts で絞る。
import * as THREE from 'three'
import { createWoodMaterial, disposeWoodMaterial } from './woodTextures'

/** 点光源の強さ（カンデラ）・届く距離・色 */
const LIGHT_INTENSITY = 4.5
const LIGHT_DISTANCE = 5.5
const LIGHT_COLOR = 0xffb870

/** 寸法 m */
const TABLE = { width: 0.6, height: 0.72 } as const
const SHADE = { top: 0.17, bottom: 0.3, height: 0.36, pleats: 28 } as const

export interface Lamps {
  readonly object: THREE.Group
  dispose(): void
}

/** positions は床の上の置き場所 (x, z) */
export function createLamps(positions: readonly (readonly [number, number])[]): Lamps {
  const group = new THREE.Group()
  group.name = 'lamps'
  const n = positions.length

  const mat = {
    gilt: new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.32, metalness: 0.55 }),
    // 傘は内側から光っている
    shade: new THREE.MeshStandardMaterial({
      color: 0xfff0d4,
      emissive: 0xffc070,
      emissiveIntensity: 1.25,
      roughness: 0.8,
      side: THREE.DoubleSide,
    }),
  }

  // 台は基本の木目（Poly Haven の素材）を暗めに
  const tableWood = createWoodMaterial({ kind: 'table', repeat: [0.4, 0.5], tint: 0xb08068 })

  // ---- 形（全部のランプで共有し、部品ごとにまとめて描く） ----
  const tableTop = new THREE.BoxGeometry(TABLE.width, 0.05, TABLE.width)
  tableTop.translate(0, TABLE.height - 0.025, 0)
  const tableBody = new THREE.BoxGeometry(TABLE.width * 0.8, TABLE.height - 0.05, TABLE.width * 0.8)
  tableBody.translate(0, (TABLE.height - 0.05) / 2, 0)

  // 壺形の台：横から見た輪郭を回転させて作る
  const urnProfile: [number, number][] = [
    [0.0, 0.0],
    [0.09, 0.0],
    [0.09, 0.03],
    [0.05, 0.06],
    [0.06, 0.1],
    [0.12, 0.2],
    [0.13, 0.27],
    [0.1, 0.35],
    [0.05, 0.4],
    [0.04, 0.44],
    [0.06, 0.47],
    [0.02, 0.5],
    [0.015, 0.62],
    [0.0, 0.62],
  ]
  const urn = new THREE.LatheGeometry(
    urnProfile.map(([r, y]) => new THREE.Vector2(r, y)),
    32,
  )
  urn.translate(0, TABLE.height, 0)

  // ひだのある傘：円すい台の縁を、ひだの数だけ波打たせる
  const shade = new THREE.CylinderGeometry(SHADE.top, SHADE.bottom, SHADE.height, SHADE.pleats * 2, 1, true)
  {
    const pos = shade.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const z = pos.getZ(i)
      const a = Math.atan2(z, x)
      const wave = 1 + 0.045 * Math.cos(a * SHADE.pleats)
      pos.setX(i, x * wave)
      pos.setZ(i, z * wave)
    }
    shade.computeVertexNormals()
  }
  const shadeY = TABLE.height + 0.5 + SHADE.height / 2 - 0.04
  shade.translate(0, shadeY, 0)

  const geometries = [tableTop, tableBody, urn, shade]
  const parts: [THREE.BufferGeometry, THREE.Material][] = [
    [tableTop, tableWood],
    [tableBody, tableWood],
    [urn, mat.gilt],
    [shade, mat.shade],
  ]
  const m4 = new THREE.Matrix4()
  for (const [geometry, material] of parts) {
    const mesh = new THREE.InstancedMesh(geometry, material, n)
    positions.forEach(([x, z], i) => mesh.setMatrixAt(i, m4.makeTranslation(x, 0, z)))
    group.add(mesh)
  }

  // ---- 光源：傘の中 ----
  for (const [x, z] of positions) {
    const light = new THREE.PointLight(LIGHT_COLOR, LIGHT_INTENSITY, LIGHT_DISTANCE, 2)
    light.position.set(x, shadeY - 0.05, z)
    group.add(light)
  }

  return {
    object: group,
    dispose() {
      for (const g of geometries) g.dispose()
      for (const m of Object.values(mat)) m.dispose()
      disposeWoodMaterial(tableWood)
    },
  }
}
