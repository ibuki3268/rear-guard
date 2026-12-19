// カメラ（B2）。客に自由操作はさせず、ポインタ位置から視線を決める。
// - PLAY: ヨー ±yawDeg・ピッチ pitchMin〜pitchMax・視差ドリー ±dollyM・前後 ±forwardM（位置対応）
// - ATTRACT: ±attractYawDeg をゆっくり往復＋横ドリフト
// - focus(): 展示物へ寄って、一定時間後に戻る
// - shake(): 小さな揺れ（減衰）
// 追従はすべて指数減衰。急にポインタが飛んでも酔わない。
import * as THREE from 'three'
import type { Config } from '../config'
import type { Mode, Rng } from '../contracts'

/** ポインタ位置。画面中央が 0、右と上が +1、左と下が -1 */
export interface PointerPosition {
  readonly x: number
  readonly y: number
}

export interface CameraRig {
  setMode(mode: Mode): void
  /** point を見に寄り、holdSec 秒後に戻る */
  focus(point: THREE.Vector3, holdSec?: number, onReturn?: () => void): void
  /** 展示からカメラが戻り始める */
  releaseFocus(): void
  /** 開いた扉へ進み、完了時に通知する */
  leaveRoom(onComplete: () => void): void
  reset(): void
  /** strength は 0〜1 目安。重ねると強くなる */
  shake(strength: number): void
  update(dt: number, elapsed: number, pointer: PointerPosition): void
}

const DEG = Math.PI / 180
/** 立ち位置（目の高さ 1.6m、手前寄り） */
const HOME = new THREE.Vector3(0, 1.6, 4.4)
/** ATTRACT の往復周期 s */
const ATTRACT_PERIOD = 24
/** ATTRACT は大きく動くのでゆっくり追う */
const ATTRACT_TAU_MS = 1500
/** 寄りと戻りの時定数 s */
const FOCUS_TAU = 0.35
/** 寄ったときの展示物までの距離 m */
const FOCUS_DISTANCE = 2.3
/** 揺れの最大振幅 m */
const SHAKE_AMPLITUDE = 0.05

export function createCameraRig(
  camera: THREE.PerspectiveCamera,
  config: Readonly<Config>,
  shakeRng: Rng,
): CameraRig {
  const look = config.look
  let mode: Mode = 'play'
  const cur = { yaw: 0, pitch: 0, x: 0, z: 0 }

  const focusTarget = new THREE.Vector3()
  const focusPos = new THREE.Vector3()
  const focusQuat = new THREE.Quaternion()
  let focusLeft = 0
  let focusBlend = 0
  let onFocusReturn: (() => void) | undefined
  let leaving = false
  let leaveProgress = 0
  const leaveStart = new THREE.Vector3()
  let onLeaveComplete: (() => void) | undefined
  const leaveEnd = new THREE.Vector3(0, 1.6, -7.2)
  const leaveLook = new THREE.Vector3(0, 1.5, -9)

  let shakeAmount = 0

  // 毎フレーム new しないための作業用
  const euler = new THREE.Euler(0, 0, 0, 'YXZ')
  const baseQuat = new THREE.Quaternion()
  const basePos = new THREE.Vector3()
  const lookMatrix = new THREE.Matrix4()
  const up = new THREE.Vector3(0, 1, 0)

  const approach = (current: number, target: number, a: number) => current + (target - current) * a
  const clamp1 = (v: number) => Math.max(-1, Math.min(1, v))

  return {
    setMode(next) {
      mode = next
    },

    focus(point, holdSec = 1.2, onReturn) {
      if (leaving) return
      focusTarget.copy(point)
      // 今の立ち位置の方向から、水平に FOCUS_DISTANCE 離れた所へ寄る
      const dir = new THREE.Vector3().subVectors(camera.position, point).setY(0)
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1)
      dir.normalize().multiplyScalar(FOCUS_DISTANCE)
      focusPos.copy(point).add(dir)
      focusPos.y = Math.max(1.2, point.y + 0.5)
      lookMatrix.lookAt(focusPos, focusTarget, up)
      focusQuat.setFromRotationMatrix(lookMatrix)
      focusLeft = holdSec
      onFocusReturn = onReturn
    },

    releaseFocus() {
      if (focusLeft <= 0) return
      focusLeft = 0
      const callback = onFocusReturn
      onFocusReturn = undefined
      callback?.()
    },

    leaveRoom(onComplete) {
      if (leaving) return
      leaving = true
      leaveProgress = 0
      leaveStart.copy(camera.position)
      focusLeft = 0
      onFocusReturn = undefined
      onLeaveComplete = onComplete
    },

    reset() {
      focusLeft = 0
      focusBlend = 0
      onFocusReturn = undefined
      leaving = false
      leaveProgress = 0
      onLeaveComplete = undefined
      shakeAmount = 0
      cur.yaw = 0
      cur.pitch = 0
      cur.x = 0
      cur.z = 0
      camera.position.copy(HOME)
      camera.quaternion.identity()
    },

    shake(strength) {
      shakeAmount = Math.min(1.5, shakeAmount + strength)
    },

    update(dt, elapsed, pointer) {
      if (leaving) {
        leaveProgress = Math.min(1, leaveProgress + dt / 2.6)
        const eased = leaveProgress * leaveProgress * (3 - 2 * leaveProgress)
        camera.position.lerpVectors(leaveStart, leaveEnd, eased)
        camera.lookAt(leaveLook)
        if (leaveProgress >= 1) {
          const callback = onLeaveComplete
          onLeaveComplete = undefined
          callback?.()
        }
        return
      }

      let yaw: number
      let pitch: number
      let x: number
      let z: number
      let tauMs: number

      if (mode === 'attract') {
        yaw = Math.sin((elapsed * 2 * Math.PI) / ATTRACT_PERIOD) * look.attractYawDeg * DEG
        pitch = Math.sin(elapsed * 0.21) * 3 * DEG
        x = Math.sin(elapsed * 0.13) * look.dollyM * 0.7
        z = 0
        tauMs = ATTRACT_TAU_MS
      } else {
        const px = clamp1(pointer.x)
        const py = clamp1(pointer.y)
        // ポインタを右へ → 右を向く（three の yaw は左回りが正なので符号を反転）
        yaw = -px * look.yawDeg * DEG
        pitch = (py >= 0 ? py * look.pitchMaxDeg : -py * look.pitchMinDeg) * DEG
        x = px * look.dollyM
        // 上部へ寄せると近づき、下部で引く
        z = -py * look.forwardM
        tauMs = look.followTauMs
      }

      // 時定数 0 以下は即追従。0/0 で NaN にならないよう別扱いし、a は [0, 1] に収めて行き過ぎ・発散を防ぐ
      const a = tauMs > 0 ? Math.min(1, Math.max(0, 1 - Math.exp((-dt * 1000) / tauMs))) : 1
      cur.yaw = approach(cur.yaw, yaw, a)
      cur.pitch = approach(cur.pitch, pitch, a)
      cur.x = approach(cur.x, x, a)
      cur.z = approach(cur.z, z, a)

      euler.set(cur.pitch, cur.yaw, 0)
      baseQuat.setFromEuler(euler)
      basePos.set(HOME.x + cur.x, HOME.y, HOME.z + cur.z)

      if (focusLeft > 0) {
        focusLeft = Math.max(0, focusLeft - dt)
        if (focusLeft === 0) {
          const callback = onFocusReturn
          onFocusReturn = undefined
          callback?.()
        }
      }
      const fa = 1 - Math.exp(-dt / FOCUS_TAU)
      focusBlend = approach(focusBlend, focusLeft > 0 ? 1 : 0, fa)

      if (focusBlend > 1e-3) {
        camera.position.lerpVectors(basePos, focusPos, focusBlend)
        camera.quaternion.slerpQuaternions(baseQuat, focusQuat, focusBlend)
      } else {
        camera.position.copy(basePos)
        camera.quaternion.copy(baseQuat)
      }

      if (shakeAmount > 1e-3) {
        const s = shakeAmount * SHAKE_AMPLITUDE
        camera.position.x += (shakeRng.next() * 2 - 1) * s
        camera.position.y += (shakeRng.next() * 2 - 1) * s
        shakeAmount *= Math.exp(-dt * 6)
      }
    },
  }
}
