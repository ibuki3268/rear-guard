// 入力（A5）。ポインタ位置の追跡と、Raycaster によるクリック判定。
// 柱などの遮蔽物を先に当てるので、柱の向こうに隠れた展示物は触れない。
// 判定だけを行い、触った後のこと（回数・反応・カメラ・イベント）は onPick を渡した側が決める。
import * as THREE from 'three'
import type { Clock, Exhibit } from '../contracts'
import type { PointerPosition } from './cameraRig'

export interface PointerInputOptions {
  /** イベントを受ける要素（描画先の canvas） */
  element: HTMLElement
  camera: THREE.Camera
  clock: Clock
  /** 触れる展示物。配列を後から増減してよい */
  exhibits: readonly Exhibit[]
  /** クリックを遮る物 */
  occluders: readonly THREE.Object3D[]
  onPick(exhibit: Exhibit, point: THREE.Vector3): void
  onInfo?(exhibit: Exhibit): void
  onMiss?(): void
}

export interface PointerInput {
  /** 画面中央が 0、右と上が +1 */
  readonly pointer: PointerPosition
  /** 最後に操作があった時刻（clock 基準、ms）。無操作リセット（A4）用 */
  readonly lastActivityAt: number
  /** 毎フレーム呼ぶ。ホバー中の展示物でカーソルを変える */
  update(): void
  dispose(): void
}

export function createPointerInput(options: PointerInputOptions): PointerInput {
  const { element, camera, clock, exhibits, occluders, onPick, onInfo, onMiss } = options
  const pointer = { x: 0, y: 0 }
  let lastActivityAt = clock.now()

  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const occluderSet = new Set(occluders)

  /** 最初に当たった物を識別し、遮蔽物と何もない場所を分ける */
  function hitTest(
    x: number,
    y: number,
  ):
    | { exhibit: Exhibit; point: THREE.Vector3; kind: 'exhibit' | 'info' }
    | { kind: 'occluder' }
    | null {
    const owner = new Map<THREE.Object3D, Exhibit>()
    const infoOwner = new Map<THREE.Object3D, Exhibit>()
    const targets: THREE.Object3D[] = [...occluders]
    for (const exhibit of exhibits) {
      for (const t of exhibit.hitTargets) {
        owner.set(t, exhibit)
        targets.push(t)
      }
      for (const t of exhibit.infoTargets ?? []) {
        infoOwner.set(t, exhibit)
        targets.push(t)
      }
    }
    ndc.set(x, y)
    raycaster.setFromCamera(ndc, camera)
    const [first] = raycaster.intersectObjects(targets, true)
    if (!first) return null
    // 当たった子から親へ辿り、登録された hitTarget を探す
    for (let o: THREE.Object3D | null = first.object; o; o = o.parent) {
      const infoExhibit = infoOwner.get(o)
      if (infoExhibit) return { exhibit: infoExhibit, point: first.point, kind: 'info' }
      const exhibit = owner.get(o)
      if (exhibit) return { exhibit, point: first.point, kind: 'exhibit' }
      if (occluderSet.has(o)) return { kind: 'occluder' }
    }
    return null
  }

  function updatePointer(e: PointerEvent): boolean {
    const rect = element.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return false
    pointer.x = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1))
    pointer.y = Math.max(-1, Math.min(1, -(((e.clientY - rect.top) / rect.height) * 2 - 1)))
    lastActivityAt = clock.now()
    return true
  }

  const onMove = (e: PointerEvent) => {
    updatePointer(e)
  }

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !updatePointer(e)) return
    const hit = hitTest(pointer.x, pointer.y)
    if (!hit) {
      onMiss?.()
      return
    }
    if (hit.kind === 'occluder') return
    try {
      if (hit.kind === 'info') onInfo?.(hit.exhibit)
      else onPick(hit.exhibit, hit.point)
    } catch (error) {
      console.error(`[input] onPick for ${hit.exhibit.id} threw`, error)
    }
  }

  // 放送やプレートの上を通っても視線は追う（UI 側は pointer-events: none）
  window.addEventListener('pointermove', onMove)
  element.addEventListener('pointerdown', onDown)

  return {
    pointer,
    get lastActivityAt() {
      return lastActivityAt
    },
    update() {
      // カメラは追従で動き続けるので、ポインタが止まっていても毎フレーム判定する
      element.style.cursor = hitTest(pointer.x, pointer.y) ? 'pointer' : ''
    },
    dispose() {
      window.removeEventListener('pointermove', onMove)
      element.removeEventListener('pointerdown', onDown)
      element.style.cursor = ''
    },
  }
}
