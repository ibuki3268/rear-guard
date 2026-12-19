import type { Clock, ExhibitId, GameEventBus, GameEvents, Rng } from '../contracts'
import { createEscapePuzzle, type EscapePuzzle } from './escapePuzzle'

export type EscapeAttemptResult = 'continue' | 'escaped' | 'bad-end' | 'none'

export interface EscapeRun {
  readonly puzzle: EscapePuzzle | null
  readonly playerName: string
  readonly finished: boolean
  start(playerName: string): void
  reset(): void
  selectExhibit(id: ExhibitId): boolean
  registerClick(): void
  finishAttempt(): EscapeAttemptResult
  complete(): void
}

export function createEscapeRun(options: {
  rng: Rng
  bus: GameEventBus
  clock: Clock
  onEscaped?: () => void
}): EscapeRun {
  const { rng, bus, clock, onEscaped } = options
  let puzzle: EscapePuzzle | null = null
  let step = 0
  let mistakes = 0
  let activeId: ExhibitId | null = null
  let clickCount = 0
  let playerName = ''
  let finished = false
  let awaitingEscape = false

  function emit(
    status: GameEvents['escape:changed']['status'] = 'playing',
    notice: string | null = null,
  ): void {
    bus.emit('escape:changed', {
      status,
      step,
      mistakes,
      activeId,
      clickCount,
      playerName,
      notice,
    })
  }

  function reset(): void {
    puzzle = null
    step = 0
    mistakes = 0
    activeId = null
    clickCount = 0
    playerName = ''
    finished = false
    awaitingEscape = false
  }

  function finishAttempt(): EscapeAttemptResult {
    if (!puzzle || !activeId) return 'none'

    const id = activeId
    const count = clickCount
    activeId = null
    clickCount = 0

    const expectedId = puzzle.orderedIds[step]
    const expected = puzzle.entries.find((entry) => entry.id === expectedId)
    if (!expected) throw new Error(`脱出謎の正解データがありません: ${expectedId}`)

    if (id === expectedId && count === expected.clickCount) {
      step++
      if (step === puzzle.orderedIds.length) {
        finished = true
        awaitingEscape = true
        emit('playing', 'すべての手順を確認しました。出口へ向かいます。')
        onEscaped?.()
        return 'escaped'
      }
      emit('playing', '正解。次の作品を確認してください。')
      return 'continue'
    }

    mistakes++
    if (mistakes >= 3) {
      finished = true
      emit('bad-end', 'あなたは新しい展示品として収蔵されました。')
      return 'bad-end'
    }

    const notice = mistakes === 2
      ? '警告。次の誤答で、あなた自身が標本になります。'
      : '誤った手順です。展示から離れて、手掛かりを確認してください。'
    bus.emit('broadcast', { text: notice, at: clock.now() })
    emit('playing', notice)
    return 'continue'
  }

  return {
    get puzzle() {
      return puzzle
    },
    get playerName() {
      return playerName
    },
    get finished() {
      return finished
    },
    start(name) {
      reset()
      puzzle = createEscapePuzzle(rng)
      playerName = name
      emit()
    },
    reset,
    selectExhibit(id) {
      if (finished) return false
      if (!puzzle) throw new Error('脱出謎が開始されていません')
      if (activeId && activeId !== id) {
        const result = finishAttempt()
        if (result === 'escaped' || result === 'bad-end') return false
      }
      if (activeId !== id) {
        activeId = id
        clickCount = 0
      }
      return true
    },
    registerClick() {
      if (!activeId || finished) throw new Error('展示クリック前に脱出手順を選択してください')
      clickCount++
      emit()
    },
    finishAttempt,
    complete() {
      if (!awaitingEscape) throw new Error('脱出完了前に出口演出が終了しました')
      awaitingEscape = false
      emit('escaped')
    },
  }
}
