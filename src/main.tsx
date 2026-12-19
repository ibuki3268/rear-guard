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
import { createEffects } from './effects'
import { createEventBus } from './events'
import { createCameraRig } from './three/cameraRig'
import { createPointerInput } from './three/input'
import { createRoom } from './three/room'
import { createGameFlow } from './game'
import { Ui } from './ui'

// ---- 注入するもの ----------------------------------------------------------

const config = loadConfig(window.location.search)
const clock: Clock = { now: () => performance.now() }
const seed = config.seed ?? Date.now()
const rng = createRng(seed)
const shakeRng = createRng(seed ^ 0x9e3779b9)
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

const room = createRoom()
scene.add(room.object)

const rig = createCameraRig(camera, config, shakeRng)
// カメラはゲームの状態遷移（mode:changed）に追従する。
// createGameFlow は作った時点で最初の mode:changed（attract）を出すので、購読はその前に置く
events.on('mode:changed', ({ to }) => rig.setMode(to))
const game = createGameFlow({ config, clock, rng, bus: events })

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

// 仮展示物を5つ置き、進捗表示・結果判定と ExhibitId を揃える
const exhibits: Exhibit[] = [
  createPlaceholderExhibit('vase', 0xc8553d, new THREE.Vector3(-3.5, 0, -4.4), ctx),
  createPlaceholderExhibit('statue', 0xe0d6c3, new THREE.Vector3(0, 0, 0.8), ctx),
  createPlaceholderExhibit('aquarium', 0x3d7ac8, new THREE.Vector3(-7.2, 0, -0.6), ctx),
  createPlaceholderExhibit('painting', 0x9b543c, new THREE.Vector3(7.2, 0, -0.6), ctx),
  createPlaceholderExhibit('dino', 0xd8c6a5, new THREE.Vector3(3.5, 0, -4.4), ctx),
]
for (const exhibit of exhibits) scene.add(exhibit.object)

// 触った音・埃・粉。exhibit:touched を聞いて動く
const effects = createEffects({
  parent: scene,
  events,
  rng,
  particles: true,
  locate: (id) => {
    const e = exhibits.find((x) => x.id === id)
    return e ? new THREE.Box3().setFromObject(e.object).getCenter(new THREE.Vector3()) : null
  },
})

// 触ったとき：回数を数え、カメラが寄って揺れ、展示物が反応し、イベントを流す
const focusBox = new THREE.Box3()
let attractStarted = false
const input = createPointerInput({
  element: renderer.domElement,
  camera,
  clock,
  exhibits,
  occluders: room.occluders,
  onPick(exhibit) {
    if (!attractStarted) return
    const count = game.touch(exhibit.id)
    if (count <= 0) return
    rig.focus(focusBox.setFromObject(exhibit.object).getCenter(new THREE.Vector3()))
    rig.shake(0.6)
    try {
      exhibit.touch(count)
    } catch (error) {
      console.error(`[touch] ${exhibit.id} touch failed`, error)
    }
  },
})

function resize(): void {
  const w = window.innerWidth
  const h = window.innerHeight
  renderer.setSize(w, h)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
}
window.addEventListener('resize', resize)
resize()

window.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() === 'r') game.reset()
})

// 描画ループ。展示物1点のエラーでループを止めない（同じ展示物のエラーは1回だけ出す）
const failed = new Set<ExhibitId>()
const failedDemo = new Set<ExhibitId>()
const start = clock.now()
const demoIntervalMs = 5_000
let nextDemoAt = start + demoIntervalMs
let demoIndex = 0
let last = start
renderer.setAnimationLoop(() => {
  const now = clock.now()
  const dt = Math.min((now - last) / 1000, 0.1)
  const elapsed = (now - start) / 1000
  last = now
  input.update()
  game.update(now, input.lastActivityAt)
  if (attractStarted && game.mode === 'attract') {
    if (now >= nextDemoAt) {
      const demo = exhibits[demoIndex]
      demoIndex = (demoIndex + 1) % exhibits.length
      nextDemoAt = now + demoIntervalMs
      // Demo reactions bypass game/events so they cannot trigger sounds or progress.
      try {
        demo.touch(1)
      } catch (error) {
        if (!failedDemo.has(demo.id)) {
          failedDemo.add(demo.id)
          console.error(`[demo] ${demo.id} touch failed`, error)
        }
      }
    }
  } else {
    nextDemoAt = now + demoIntervalMs
  }
  rig.update(dt, elapsed, input.pointer)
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
  effects.update(dt, elapsed)
  renderer.render(scene, camera)
})

// ---- React の画面（放送・プレート・ボタン・画面切り替えだけ） ---------------------

createRoot(uiRoot).render(
  <StrictMode>
    <Ui
      bus={events}
      clock={clock}
      debug={config.debug}
      game={game}
      onStartAttract={() => {
        attractStarted = true
        nextDemoAt = clock.now() + demoIntervalMs
      }}
    />
  </StrictMode>,
)
