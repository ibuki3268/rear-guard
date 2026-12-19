import type { Config } from '../config'
import type {
  ExhibitId,
  GameEventBus,
  Rng,
  Clock,
  Mode,
  SessionType,
} from '../contracts'
import { bundledLines, fetchLines, fetchSpecimen, postLog, type Line } from '../data/api'

export const ALL_EXHIBIT_IDS: readonly ExhibitId[] = [
  'vase',
  'statue',
  'aquarium',
  'painting',
  'dino',
]

export interface GameFlow {
  readonly mode: Mode
  readonly sessionType: SessionType
  setSessionType(type: SessionType): void
  start(): void
  touch(id: ExhibitId, source?: 'visitor' | 'debug'): number
  reset(): void
  update(now: number, lastActivityAt: number): void
  dispose(): void
}

export interface GameFlowOptions {
  config: Readonly<Config>
  clock: Clock
  rng: Rng
  bus: GameEventBus
}

function clampAnger(level: number): number {
  if (!Number.isFinite(level)) return 0
  return Math.min(3, Math.max(0, Math.floor(level)))
}

function trimLine(text: string): string {
  const chars = Array.from(text.trim())
  if (chars.length === 0) return ''
  return chars.length > 80 ? `${chars.slice(0, 79).join('')}…` : chars.join('')
}

export function createGameFlow(options: GameFlowOptions): GameFlow {
  const { config, clock, rng, bus } = options
  let mode: Mode = 'attract'
  let sessionType: SessionType = 'gallery'
  let anger = 0
  let playStartedAt = 0
  let lines: Line[] = [...bundledLines]
  const perExhibit = new Map<ExhibitId, number>()
  const touched = new Set<ExhibitId>()
  let disposed = false
  let playGeneration = 0

  const at = () => clock.now()

  void fetchLines(undefined, config.apiTimeoutMs).then((loaded) => {
    if (!disposed) lines = loaded
  })

  bus.emit('mode:changed', { from: 'attract', to: 'attract', at: at() })

  function setMode(from: Mode, to: Mode): void {
    if (from === to) return
    mode = to
    bus.emit('mode:changed', { from, to, at: at() })
  }

  function setAnger(next: number): void {
    const normalized = clampAnger(next)
    if (normalized === anger) return
    anger = normalized
    bus.emit('anger:changed', { level: anger, at: at() })
  }

  function startPlay(): number {
    mode = 'play'
    setAnger(0)
    playStartedAt = at()
    playGeneration += 1
    return playGeneration
  }

  function broadcastFor(id: ExhibitId): void {
    const candidates = lines.filter((line) =>
      line.tag === id && clampAnger(line.anger) === anger,
    )
    const pool = candidates.length
      ? candidates
      : lines.filter((line) =>
        line.tag === 'common' && clampAnger(line.anger) === anger,
      )
    const fallback = lines.find((line) => line.tag === 'common' && clampAnger(line.anger) === 0)
    const line = pool.length
      ? pool[Math.floor(rng.next() * pool.length)]
      : fallback
    if (!line) return
    const text = trimLine(line.text)
    if (text) bus.emit('broadcast', { text, at: at() })
  }

  function resetPlay(): void {
    const from = mode
    playGeneration += 1
    perExhibit.clear()
    touched.clear()
    setAnger(0)
    setMode(from, 'attract')
  }

  return {
    get mode() {
      return mode
    },
    get sessionType() {
      return sessionType
    },
    setSessionType(type) {
      sessionType = type
    },
    start() {
      if (disposed || mode !== 'attract') return
      const from = mode
      startPlay()
      bus.emit('mode:changed', { from, to: mode, at: at() })
    },
    touch(id, source = 'visitor') {
      // 結果（全部触った後）でも触れる。反応・粒子・音・放送は続き、回数も増える。
      // 呼び込みへ戻るのは今まで通り、無操作が続いたとき（update）
      if (disposed) return -1

      let enteredPlay = false
      let transitionGeneration = playGeneration
      if (mode === 'attract') {
        transitionGeneration = startPlay()
        enteredPlay = true
      }

      const count = (perExhibit.get(id) ?? 0) + 1
      perExhibit.set(id, count)
      touched.add(id)

      const total = [...perExhibit.values()].reduce((sum, value) => sum + value, 0)
      setAnger(clampAnger(Math.floor(total / 3)))

      bus.emit('exhibit:touched', { id, count, at: at() })
      if (enteredPlay) {
        const transitionAt = at()
        queueMicrotask(() => {
          if (playGeneration === transitionGeneration && mode === 'play') {
            bus.emit('mode:changed', { from: 'attract', to: 'play', at: transitionAt })
          }
        })
      }
      if (source === 'visitor' && sessionType === 'gallery') {
        void postLog({
          event: 'exhibit:touched',
          exhibit: id,
          anger,
          elapsed_ms: Math.max(0, Math.floor(at() - playStartedAt)),
        }, config.apiTimeoutMs)
      }
      if (sessionType === 'gallery') broadcastFor(id)

      // 結果に入るのは、全部そろった最初の1回だけ（結果の中で触っても、入り直さない）
      if (sessionType === 'gallery' && mode !== 'result' && ALL_EXHIBIT_IDS.every((exhibitId) => touched.has(exhibitId))) {
        setMode(mode, 'result')
        const seed = Math.floor(rng.next() * 0x100000000)
        const resultGeneration = playGeneration
        void fetchSpecimen(seed, config.apiTimeoutMs).then((specimen) => {
          if (disposed || mode !== 'result' || resultGeneration !== playGeneration) return
          const text = trimLine(`本日の展示物は「${specimen.name}」です。`)
          if (text) bus.emit('broadcast', { text, at: at() })
        })
      }

      return count
    },
    reset() {
      resetPlay()
    },
    update(now, lastActivityAt) {
      if (disposed || mode === 'attract' || sessionType === 'escape') return
      if (now - lastActivityAt >= config.idleResetMs) resetPlay()
    },
    dispose() {
      disposed = true
    },
  }
}
