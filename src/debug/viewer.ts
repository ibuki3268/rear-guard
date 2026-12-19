// 展示品ビューア（?debug=2）。デバッグ用の確認画面で、本番の画面には出ない。
// 無地の舞台に展示品を1点だけ置き、マウスで回して見ながら、触った反応を何度でも試せる。
// - ドラッグ：回す  ホイール：寄る・引く  右ドラッグ：平行移動
// - Space / クリック：触る  ← →：切り替え  R：作り直し
// 展示品を足したら、下の ENTRIES に1行足す。
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Config } from '../config'
import type { Exhibit, ExhibitContext, GameEventBus, GameEvents, Rng } from '../contracts'
import { createEventBus } from '../events'
import { createMarbleBustExhibit } from '../exhibits/marbleBust'
import { createStatueExhibit } from '../exhibits/statue'
import { createTankExhibit } from '../exhibits/tank'
import { createVaseExhibit } from '../exhibits/vase'

interface Entry {
  label: string
  create(ctx: ExhibitContext): Exhibit
}

/**
 * vase.ts / tank.ts は contracts.ts の Exhibit と形が違う（group / onTouch / update(dt)）。
 * ビューアの中だけで Exhibit に包んで同じように扱う。
 */
function wrapLegacy(
  id: Exhibit['id'],
  legacy: { group: THREE.Group; onTouch(): void; update(dt: number): void; dispose(): void },
): Exhibit {
  return {
    id,
    object: legacy.group,
    hitTargets: [legacy.group],
    update: (dt) => legacy.update(dt),
    touch: () => legacy.onTouch(),
    dispose: () => legacy.dispose(),
  }
}

const ENTRIES: readonly Entry[] = [
  { label: '像（statue.ts）', create: (ctx) => createStatueExhibit(ctx) },
  { label: '胸像（marbleBust.ts）', create: (ctx) => createMarbleBustExhibit(ctx) },
  {
    label: '壺（vase.ts）',
    create: (ctx) => wrapLegacy('vase', createVaseExhibit({ random: () => ctx.rng.next() })),
  },
  {
    label: '水槽（tank.ts）',
    create: (ctx) => wrapLegacy('aquarium', createTankExhibit({ random: () => ctx.rng.next() })),
  },
]

/** mulberry32。作り直すたびに同じ種から始めて、見た目を再現できるようにする */
function createRng(seed: number): Rng {
  let s = seed >>> 0
  return {
    next() {
      s = (s + 0x6d2b79f5) >>> 0
      let t = s
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    },
  }
}

export function startExhibitViewer(config: Readonly<Config>): void {
  document.body.style.margin = '0'
  document.body.style.overflow = 'hidden'
  document.body.style.background = '#000'
  document.title = '展示品ビューア（debug=2）'

  // ---- 描画 ----
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = config.exposure
  renderer.outputColorSpace = THREE.SRGBColorSpace
  Object.assign(renderer.domElement.style, { position: 'fixed', inset: '0' })
  document.body.append(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x24262b)

  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 100)
  camera.position.set(2.2, 1.8, 3.2)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true

  // 舞台：床の円盤＋1m方眼（大きさの目安）＋明るめの3点照明
  const stage = new THREE.Mesh(
    new THREE.CircleGeometry(3, 64),
    new THREE.MeshStandardMaterial({ color: 0x3a3c42, roughness: 0.9 }),
  )
  stage.rotation.x = -Math.PI / 2
  scene.add(stage)
  const grid = new THREE.GridHelper(6, 6, 0x666a74, 0x4a4d55)
  grid.position.y = 0.002
  scene.add(grid)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.4))
  const key = new THREE.DirectionalLight(0xfff2e0, 2.2)
  key.position.set(3, 5, 4)
  const rim = new THREE.DirectionalLight(0xc8dcff, 1.2)
  rim.position.set(-4, 3, -3)
  scene.add(key, rim)

  // ---- 展示品の入れ替え ----
  let events: GameEventBus = createEventBus<GameEvents>()
  const clock = { now: () => performance.now() }
  let index = 0
  let current: Exhibit | null = null
  let count = 0
  let failed = false

  function load(next: number, refit = true): void {
    if (current) {
      scene.remove(current.object)
      try {
        current.dispose()
      } catch (error) {
        console.error('[viewer] dispose failed', error)
      }
    }
    events.clear()
    events = createEventBus<GameEvents>()
    index = (next + ENTRIES.length) % ENTRIES.length
    count = 0
    failed = false
    const ctx: ExhibitContext = { config, rng: createRng(config.seed ?? 12345), clock, events }
    try {
      current = ENTRIES[index].create(ctx)
      scene.add(current.object)
    } catch (error) {
      current = null
      console.error(`[viewer] ${ENTRIES[index].label} の作成に失敗`, error)
    }
    if (refit) fit()
    refreshPanel()
  }

  /** 展示品全体が収まる距離にカメラを置く */
  function fit(): void {
    if (!current) return
    const box = new THREE.Box3().setFromObject(current.object)
    const center = box.getCenter(new THREE.Vector3())
    const radius = box.getBoundingSphere(new THREE.Sphere()).radius
    const distance = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.1
    controls.target.copy(center)
    camera.position.copy(center).add(new THREE.Vector3(0.45, 0.3, 1).normalize().multiplyScalar(distance))
    controls.update()
  }

  function touch(): void {
    if (!current) return
    count += 1
    try {
      current.touch(count)
    } catch (error) {
      console.error('[viewer] touch failed', error)
    }
    // 本番と同じく、触ったことはイベントでも流す（イベントを聞く展示品向け）
    events.emit('exhibit:touched', { id: current.id, count, at: clock.now() })
    refreshPanel()
  }

  // ---- 操作パネル（素の DOM。React は使わない） ----
  const panel = document.createElement('div')
  Object.assign(panel.style, {
    position: 'fixed',
    top: '8px',
    left: '8px',
    padding: '8px',
    background: 'rgba(0,0,0,0.65)',
    color: '#eee',
    font: '12px sans-serif',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    maxWidth: '320px',
  })
  document.body.append(panel)

  const title = document.createElement('div')
  title.style.fontWeight = 'bold'
  const info = document.createElement('div')
  const stats = document.createElement('div')
  stats.style.fontFamily = 'monospace'
  const row = document.createElement('div')
  Object.assign(row.style, { display: 'flex', flexWrap: 'wrap', gap: '4px' })
  const hint = document.createElement('div')
  hint.style.opacity = '0.7'
  hint.textContent = 'ドラッグ:回す ホイール:寄る 右ドラッグ:移動 / Space・クリック:触る ←→:切替 R:作り直し'
  panel.append(title, info, row, stats, hint)

  const button = (label: string, onClick: () => void) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    b.addEventListener('click', onClick)
    row.append(b)
  }
  button('◀ 前', () => load(index - 1))
  button('次 ▶', () => load(index + 1))
  button('触る', touch)
  button('連打×5', () => {
    for (let i = 0; i < 5; i++) touch()
  })
  button('作り直し', () => load(index, false))
  button('呼び込みへ', () => events.emit('mode:changed', { from: 'play', to: 'attract', at: clock.now() }))
  button('全体を映す', fit)

  function refreshPanel(): void {
    title.textContent = `${index + 1} / ${ENTRIES.length}  ${ENTRIES[index].label}`
    info.textContent = current
      ? `id: ${current.id}  触った回数: ${count}${failed ? '  ※ update でエラー（Console）' : ''}`
      : '作成に失敗（Console を見る）'
  }

  // ---- 入力 ----
  window.addEventListener('keydown', (e) => {
    if (e.key === ' ') {
      e.preventDefault()
      touch()
    } else if (e.key === 'ArrowRight') load(index + 1)
    else if (e.key === 'ArrowLeft') load(index - 1)
    else if (e.key.toLowerCase() === 'r') load(index, false)
  })

  // ドラッグ（回す）とクリック（触る）を、押してから動いた量で分ける
  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  let downAt: { x: number; y: number } | null = null
  renderer.domElement.addEventListener('pointerdown', (e) => {
    downAt = e.button === 0 ? { x: e.clientX, y: e.clientY } : null
  })
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downAt || !current) return
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y)
    downAt = null
    if (moved > 4) return
    const rect = renderer.domElement.getBoundingClientRect()
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    raycaster.setFromCamera(ndc, camera)
    if (raycaster.intersectObjects(current.hitTargets as THREE.Object3D[], true).length > 0) touch()
  })

  function resize(): void {
    renderer.setSize(window.innerWidth, window.innerHeight)
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)
  resize()

  // ---- ループ ----
  let last = clock.now()
  const start = last
  renderer.setAnimationLoop(() => {
    const now = clock.now()
    const dt = Math.min((now - last) / 1000, 0.1)
    last = now
    controls.update()
    if (current && !failed) {
      try {
        current.update(dt, (now - start) / 1000)
      } catch (error) {
        failed = true
        console.error('[viewer] update failed', error)
        refreshPanel()
      }
    }
    renderer.render(scene, camera)
    const r = renderer.info.render
    stats.textContent = `draw calls ${r.calls}  triangles ${r.triangles.toLocaleString()}`
  })

  load(0)
}
