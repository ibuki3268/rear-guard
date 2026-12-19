// vase.ts / tank.ts / picture.ts / dino.ts は contracts.ts の Exhibit と形が違う（group / onTouch / update(dt)）。
// 各ファイルには手を入れず、使う側でここを通して Exhibit として扱う。
import * as THREE from 'three'
import type { Exhibit } from '../contracts'

export interface LegacyExhibit {
  group: THREE.Group
  onTouch(): void
  update(dt: number): void
  dispose(): void
}

export interface WrappedLegacyExhibit extends Exhibit {
  /** 触られていたら作り直して、触られる前の状態に戻す */
  reset(): void
}

/**
 * - 旧形式の group は自分で position を書き換えることがある（tank.ts は揺れの後に x=0 へ戻す）。
 *   そのまま置くと配置が消えるので、外側の入れ物に入れ、置く・回すは入れ物に対して行う。
 * - 旧形式は触られた回数を中に持ち続け、戻す口がない。呼び込みの実演で触られた分が
 *   次のプレイに持ち越されるので、ゲームの回数（count）が中の回数以下なら作り直してから触る。
 */
export function wrapLegacy(id: Exhibit['id'], create: () => LegacyExhibit): WrappedLegacyExhibit {
  const holder = new THREE.Group()
  holder.name = `exhibit-${id}`
  let legacy = create()
  holder.add(legacy.group)
  let touches = 0
  const hitTargets: THREE.Object3D[] = [legacy.group]

  const rebuild = () => {
    holder.remove(legacy.group)
    legacy.dispose()
    legacy = create()
    holder.add(legacy.group)
    hitTargets[0] = legacy.group
    touches = 0
  }

  return {
    id,
    object: holder,
    hitTargets,
    update: (dt) => legacy.update(dt),
    touch(count) {
      if (count <= touches) rebuild()
      legacy.onTouch()
      touches += 1
    },
    reset() {
      if (touches > 0) rebuild()
    },
    dispose: () => legacy.dispose(),
  }
}
