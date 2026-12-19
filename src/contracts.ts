// 型と契約。展示物・モード・イベントの境界をここで決める。
// 実装は置かない（型だけ）。three への依存も型のみ。
import type { Object3D } from 'three'
import type { Config } from './config'
import type { EventBus } from './events'

/** 画面の状態。ATTRACT（呼び込み）→ PLAY → RESULT（プレート）→ ATTRACT */
export type Mode = 'attract' | 'play' | 'result'
export type SessionType = 'gallery' | 'escape'

/** 展示物の識別子。API の tag（/api/v1/lines?tag=vase）と同じ文字列を使う */
export type ExhibitId = 'vase' | 'statue' | 'aquarium' | 'painting' | 'dino'

/** 乱数。Math.random() を直接呼ばず、これを注入して使う。値は [0, 1) */
export interface Rng {
  next(): number
}

/** 時刻。Date.now() / performance.now() を直接呼ばず、これを注入して使う。単位 ms */
export interface Clock {
  now(): number
}

/** アプリ全体で流れるイベント。キーがイベント名、値が中身 */
export interface GameEvents {
  /** 展示物が触られた。count はその展示物を触った通算回数（1始まり） */
  'exhibit:touched': { id: ExhibitId; count: number; at: number }
  /** 展示物の反応が終わって戻った（カメラを戻す合図などに使う） */
  'exhibit:settled': { id: ExhibitId; at: number }
  /** モードが変わった */
  'mode:changed': { from: Mode; to: Mode; at: number }
  /** 怒り段階が変わった（0 = 平常） */
  'anger:changed': { level: number; at: number }
  /** 館内放送を出す */
  broadcast: { text: string; at: number }
  /** 脱出モードの進行・終了 */
  'escape:changed': {
    status: 'playing' | 'escaped' | 'bad-end'
    step: number
    mistakes: number
    activeId: ExhibitId | null
    clickCount: number
    playerName: string
    notice: string | null
  }
  /** 像の説明札から手掛かり一覧を開く */
  'clues:open': { open: true }
}

export type GameEventBus = EventBus<GameEvents>

/** 展示物を作るときに渡すもの。展示物は他の展示物を直接参照しない */
export interface ExhibitContext {
  readonly config: Readonly<Config>
  readonly rng: Rng
  readonly clock: Clock
  readonly events: GameEventBus
}

/** 展示物1点。Three.js の世界に属し、React は混ぜない */
export interface Exhibit {
  readonly id: ExhibitId
  /** シーンに追加するルート */
  readonly object: Object3D
  /** クリック判定の対象（Raycaster に渡す） */
  readonly hitTargets: readonly Object3D[]
  /** 説明札など、展示物への接触と区別して操作する領域 */
  readonly infoTargets?: readonly Object3D[]
  /** 毎フレーム呼ばれる。dt は前フレームからの秒、elapsed は開始からの秒 */
  update(dt: number, elapsed: number): void
  /** 触られたときの反応。count は通算回数（1始まり） */
  touch(count: number): void
  /** ジオメトリ・マテリアル等の後始末 */
  dispose(): void
}

export type ExhibitFactory = (ctx: ExhibitContext) => Exhibit
