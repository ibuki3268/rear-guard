// 起動点。Three.js の世界（React の外）と、React の画面（文字だけ）を別々に立ち上げる。
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import * as THREE from 'three'
import { loadConfig } from './config'
import type {
  Clock,
  Exhibit,
  ExhibitContext,
  ExhibitId,
  GameEventBus,
  GameEvents,
  Rng,
} from './contracts'
import { createEventBus } from './events'
import { Overlay } from './Overlay'

// ---- 注入するもの ----------------------------------------------------------

const config = loadConfig(window.location.search)
const clock: Clock = { now: () => performance.now() }
const rng = createRng(config.seed ?? Date.now())
const events: GameEventBus = createEventBus<GameEvents>()
const ctx: ExhibitContext = { config, rng, clock, events }

/** mulberry32。種が同じなら同じ並びになる */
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

// ---- DOM ------------------------------------------------------------------

document.body.style.margin = '0'
document.body.style.overflow = 'hidden'
document.body.style.background = '#000'

const stage = document.createElement('div')
Object.assign(stage.style, { position: 'fixed', inset: '0' })
document.body.append(stage)

const uiRoot = document.getElementById('root')!
Object.assign(uiRoot.style, { position: 'fixed', inset: '0', pointerEvents: 'none' })
document.body.append(uiRoot) // stage より上に重ねる

// ---- Three.js の世界（React の外） -------------------------------------------

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = config.exposure
renderer.outputColorSpace = THREE.SRGBColorSpace
stage.append(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x2a2622)

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100)
camera.position.set(0, 1.6, 6)
camera.lookAt(0, 0.8, 0)

scene.add(new THREE.HemisphereLight(0xfff4e0, 0x403830, 1.5))
const sun = new THREE.DirectionalLight(0xffffff, 2)
sun.position.set(3, 6, 4)
scene.add(sun)

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(16, 11),
  new THREE.MeshStandardMaterial({ color: 0x5a4a3c, roughness: 0.9 }),
)
floor.rotation.x = -Math.PI / 2
scene.add(floor)

/** 仮の展示物。本物ができたら src/exhibits/ の実装に差し替える */
function createPlaceholderExhibit(
  id: ExhibitId,
  color: number,
  position: THREE.Vector3,
  { rng }: ExhibitContext,
): Exhibit {
  const geometry = new THREE.BoxGeometry(0.8, 0.8, 0.8)
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.4 + rng.next() * 0.3,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.copy(position)
  mesh.position.y = 0.4
  const phase = rng.next() * Math.PI * 2
  let pop = 0

  return {
    id,
    object: mesh,
    hitTargets: [mesh],
    update(dt, elapsed) {
      mesh.rotation.y = elapsed * 0.4 + phase
      pop = Math.max(0, pop - dt * 3)
      mesh.scale.setScalar(1 + pop * 0.3)
    },
    touch() {
      pop = 1
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}

const exhibits: Exhibit[] = [
  createPlaceholderExhibit('vase', 0xc8553d, new THREE.Vector3(-2, 0, 0), ctx),
  createPlaceholderExhibit('statue', 0xe0d6c3, new THREE.Vector3(0, 0, 0.5), ctx),
  createPlaceholderExhibit('painting', 0x3d7ac8, new THREE.Vector3(2, 0, 0), ctx),
]
for (const exhibit of exhibits) scene.add(exhibit.object)

function resize(): void {
  const w = window.innerWidth
  const h = window.innerHeight
  renderer.setSize(w, h)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
}
window.addEventListener('resize', resize)
resize()

// 描画ループ。展示物1点のエラーでループを止めない（同じ展示物のエラーは1回だけ出す）
const failed = new Set<ExhibitId>()
const start = clock.now()
let last = start
renderer.setAnimationLoop(() => {
  const now = clock.now()
  const dt = Math.min((now - last) / 1000, 0.1)
  const elapsed = (now - start) / 1000
  last = now
  for (const exhibit of exhibits) {
    try {
      exhibit.update(dt, elapsed)
    } catch (error) {
      if (!failed.has(exhibit.id)) {
        failed.add(exhibit.id)
        console.error(`[loop] ${exhibit.id} update failed`, error)
      }
    }
  }
  renderer.render(scene, camera)
})

// ---- React の画面（放送・プレート・ボタン・画面切り替えだけ） ---------------------

createRoot(uiRoot).render(
  <StrictMode>
    <Overlay bus={events} />
  </StrictMode>,
)
