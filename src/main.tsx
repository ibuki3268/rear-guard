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
import { createDinoExhibit } from './exhibits/dino'
import { wrapLegacy, type WrappedLegacyExhibit } from './exhibits/legacy'
import { createMarbleBustExhibit } from './exhibits/marbleBust'
import { createPaintingExhibit } from './exhibits/picture'
import { createTankExhibit } from './exhibits/tank'
import { createVaseExhibit } from './exhibits/vase'
import { createCameraRig } from './three/cameraRig'
import { createPointerInput } from './three/input'
import { createRoom } from './three/room'
import { createGameFlow } from './game'
import { createEscapePuzzle, type EscapePuzzle } from './game/escapePuzzle'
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
let escapePuzzle: EscapePuzzle | null = null
let escapeStep = 0
let escapeMistakes = 0
let escapeActiveId: ExhibitId | null = null
let escapeClickCount = 0
let escapePlayerName = ''
let escapeFinished = false

function emitEscapeState(
  status: 'playing' | 'escaped' | 'bad-end' = 'playing',
  notice: string | null = null,
): void {
  events.emit('escape:changed', {
    status,
    step: escapeStep,
    mistakes: escapeMistakes,
    activeId: escapeActiveId,
    clickCount: escapeClickCount,
    playerName: escapePlayerName,
    notice,
  })
}

function beginEscape(playerName: string): void {
  escapePuzzle = createEscapePuzzle(rng)
  escapeStep = 0
  escapeMistakes = 0
  escapeActiveId = null
  escapeClickCount = 0
  escapePlayerName = playerName
  escapeFinished = false
  emitEscapeState()
}

function finishEscapeAttempt(): void {
  if (game.sessionType !== 'escape' || escapeFinished || !escapePuzzle || !escapeActiveId) return

  const id = escapeActiveId
  const clickCount = escapeClickCount
  escapeActiveId = null
  escapeClickCount = 0
  const expectedId = escapePuzzle.orderedIds[escapeStep]
  const expected = escapePuzzle.entries.find((entry) => entry.id === expectedId)
  if (!expected) throw new Error(`脱出謎の正解データがありません: ${expectedId}`)

  if (id === expectedId && clickCount === expected.clickCount) {
    escapeStep++
    if (escapeStep === escapePuzzle.orderedIds.length) {
      escapeFinished = true
      room.openDoor()
      emitEscapeState('playing', 'すべての手順を確認しました。出口へ向かいます。')
      rig.leaveRoom(() => emitEscapeState('escaped'))
      return
    }
    emitEscapeState('playing', '正解。次の作品を確認してください。')
    return
  }

  escapeMistakes++
  if (escapeMistakes >= 3) {
    escapeFinished = true
    emitEscapeState('bad-end', 'あなたは新しい展示品として収蔵されました。')
    return
  }

  const notice = escapeMistakes === 2
    ? '警告。次の誤答で、あなた自身が標本になります。'
    : '誤った手順です。展示から離れて、手掛かりを確認してください。'
  events.emit('broadcast', { text: notice, at: clock.now() })
  emitEscapeState('playing', notice)
}

/** 展示物を床の (x, z) に置き、rotY だけ回す（正面は +Z） */
function place<T extends Exhibit>(exhibit: T, x: number, z: number, rotY = 0): T {
  exhibit.object.position.set(x, 0, z)
  exhibit.object.rotation.y = rotY
  return exhibit
}

/**
 * 旧形式の展示物は毎フレーム乱数を引くので、共有の rng を渡すと他の並びがずれる。
 * 種から1本ずつ別の乱数列を作って渡す
 */
const ownRandom = (salt: number) => {
  const own = createRng(seed ^ salt)
  return () => own.next()
}

// 配置は design.md「3. 博物館感」：奥壁に壺と恐竜、左壁に絵画、右壁に水槽（窓の間）、中央手前に像
// 旧形式は作り直せるよう、作り方（関数）ごと渡す
// 作り直すたびに同じ種から乱数列を作り直す。続きの乱数を使うと、それまでに引いた回数
// （雷の回数・フレームの刻み）で見た目が変わり、「触る前の状態」に戻らなくなる
const legacyExhibits = [
  place(wrapLegacy('vase', () => createVaseExhibit({ random: ownRandom(0x1a2b3c4d) })), -3.5, -4.4),
  place(wrapLegacy('aquarium', () => createTankExhibit({ random: ownRandom(0x2b3c4d5e) })), 7.2, -1.8, -Math.PI / 2),
  place(wrapLegacy('painting', () => createPaintingExhibit({ random: ownRandom(0x3c4d5e6f) })), -6.8, -0.6, Math.PI / 2),
  place(wrapLegacy('dino', () => createDinoExhibit({ random: ownRandom(0x4d5e6f70) })), 3.5, -4.4, Math.PI), // 頭の向きを左右逆に
]
const statue = place(createMarbleBustExhibit(ctx), 0, 0.8)
const exhibits: Exhibit[] = [legacyExhibits[0], statue, ...legacyExhibits.slice(1)]
for (const exhibit of exhibits) scene.add(exhibit.object)

// 呼び込みの実演で触られた状態を、プレイに持ち越さない。
// - 呼び込みに戻ったら全部戻す
// - プレイが始まったら、そのプレイでまだ触られていない物を戻す
//   （最初の1回は mode:changed(play) より先に届くので、それは消さない）
const touchedThisPlay = new Set<ExhibitId>()
events.on('mode:changed', ({ to }) => {
  if (to === 'attract') {
    touchedThisPlay.clear()
    escapePuzzle = null
    escapeStep = 0
    escapeMistakes = 0
    escapeActiveId = null
    escapeClickCount = 0
    escapeFinished = false
    for (const e of legacyExhibits) e.reset()
  } else if (to === 'play') {
    for (const e of legacyExhibits) if (!touchedThisPlay.has(e.id)) e.reset()
  }
})

/** 寄ったときに見る点（展示物ローカル）。無ければ展示物の中心を見る */
const FOCUS_LOCAL: Partial<Record<ExhibitId, THREE.Vector3>> = {
  dino: new THREE.Vector3(1.83, 2.2, 0), // 頭骨の中心。全体の中心だと胴を見てしまう
}
function focusPoint(exhibit: Exhibit): THREE.Vector3 {
  const local = FOCUS_LOCAL[exhibit.id]
  if (local) return exhibit.object.localToWorld(local.clone())
  return new THREE.Box3().setFromObject(exhibit.object).getCenter(new THREE.Vector3())
}

// 触った音・埃・粒子。exhibit:touched を聞いて動く。粒はカメラが寄る点から出す（恐竜は頭）
const effects = createEffects({
  parent: scene,
  events,
  rng,
  particles: true,
  locate: (id) => {
    const e = exhibits.find((x) => x.id === id)
    return e ? focusPoint(e) : null
  },
})

// 触ったとき：回数を数え、カメラが寄って揺れ、展示物が反応し、イベントを流す
let attractStarted = false
const input = createPointerInput({
  element: renderer.domElement,
  camera,
  clock,
  exhibits,
  occluders: room.occluders,
  onPick(exhibit) {
    if (!attractStarted) return
    if (game.sessionType === 'escape') {
      if (escapeFinished) return
      if (!escapePuzzle) beginEscape(escapePlayerName)
      if (escapeActiveId && escapeActiveId !== exhibit.id) finishEscapeAttempt()
      if (escapeFinished) return
    }
    const count = game.touch(exhibit.id)
    if (count <= 0) return
    if (game.sessionType === 'escape') {
      if (escapeActiveId !== exhibit.id) {
        escapeActiveId = exhibit.id
        escapeClickCount = 0
      }
      escapeClickCount++
      emitEscapeState()
    }
    touchedThisPlay.add(exhibit.id)
    rig.focus(
      focusPoint(exhibit),
      1.2,
      game.sessionType === 'escape' ? finishEscapeAttempt : undefined,
    )
    rig.shake(0.6)
    try {
      exhibit.touch(count)
    } catch (error) {
      console.error(`[touch] ${exhibit.id} touch failed`, error)
    }
  },
  onInfo() {
    if (game.sessionType === 'escape') events.emit('clues:open', { open: true })
  },
  onMiss() {
    if (game.sessionType === 'escape') rig.releaseFocus()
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
/** 呼び込みの実演：1点が反応を見せる時間。過ぎたら触る前の状態へ戻す */
const demoReactMs = 5_000
/** 触っていない状態を見せる時間（各展示物について） */
const demoIdleMs = 30_000
/** 実演の間隔。1周（間隔×展示物の数）から反応時間を引いた残りが demoIdleMs になるようにする */
const demoIntervalMs = (demoReactMs + demoIdleMs) / exhibits.length
let nextDemoAt = start + demoIntervalMs
let demoIndex = 0
/** 直前に実演した旧形式の展示物と、触る前の状態へ戻す時刻 */
let lastDemo: WrappedLegacyExhibit | undefined
let demoResetAt = Infinity
let last = start
renderer.setAnimationLoop(() => {
  const now = clock.now()
  const dt = Math.min((now - last) / 1000, 0.1)
  const elapsed = (now - start) / 1000
  last = now
  input.update()
  game.update(now, input.lastActivityAt)
  if (attractStarted && game.mode === 'attract') {
    if (now >= demoResetAt) {
      lastDemo?.reset()
      lastDemo = undefined
      demoResetAt = Infinity
    }
    if (now >= nextDemoAt) {
      const demo = exhibits[demoIndex]
      demoIndex = (demoIndex + 1) % exhibits.length
      nextDemoAt = now + demoIntervalMs
      lastDemo?.reset()
      lastDemo = legacyExhibits.find((e) => e === demo)
      demoResetAt = now + demoReactMs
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
  room.update(dt)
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
      getEscapePuzzle={() => escapePuzzle}
      onRetry={() => {
        rig.releaseFocus()
        game.reset()
        room.closeDoor()
        rig.reset()
        beginEscape(escapePlayerName)
        attractStarted = true
        nextDemoAt = clock.now() + demoIntervalMs
      }}
      onReturnTitle={() => {
        rig.releaseFocus()
        game.reset()
        game.setSessionType('gallery')
        room.closeDoor()
        rig.reset()
        escapePuzzle = null
        escapeStep = 0
        escapeMistakes = 0
        escapeActiveId = null
        escapeClickCount = 0
        escapePlayerName = ''
        escapeFinished = false
        attractStarted = false
        lastDemo?.reset()
        lastDemo = undefined
        demoResetAt = Infinity
        nextDemoAt = clock.now() + demoIntervalMs
      }}
      onStartAttract={(playerName) => {
        attractStarted = true
        if (game.sessionType === 'escape') beginEscape(playerName)
        else {
          escapePuzzle = null
          escapeFinished = false
        }
        nextDemoAt = clock.now() + demoIntervalMs
      }}
    />
  </StrictMode>,
)
