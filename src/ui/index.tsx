// React の画面のまとめ役。放送・進捗・結果などの部品をここで並べる。
// Three.js には触らず、イベントだけを見る。
//
// main.tsx からの使い方:
//   <Ui bus={events} clock={clock} debug={config.debug} game={game} />
import { useCallback, useEffect, useState } from 'react'
import type { Clock, GameEventBus, GameEvents, SessionType } from '../contracts'
import type { GameFlow } from '../game'
import type { EscapePuzzle } from '../game/escapePuzzle'
import { Broadcast } from './Broadcast'
import { DevPanel } from './DevPanel'
import { EscapeOverlay } from './EscapeOverlay'
import { GuideScreen } from './GuideScreen'
import { LensSplash } from './LensSplash'
import { Progress } from './Progress'
import { TitleScreen } from './TitleScreen'
import { WelcomeTransition } from './WelcomeTransition'

const ESCAPE_END_RESET_MS = 45_000

export function Ui({
  bus,
  clock,
  debug,
  game,
  getEscapePuzzle,
  onRetry,
  onReturnTitle,
  onStartAttract,
}: {
  bus: GameEventBus
  clock: Clock
  debug: boolean
  game: GameFlow
  getEscapePuzzle(): EscapePuzzle | null
  onRetry(): void
  onReturnTitle(): void
  onStartAttract(playerName: string): void
}) {
  const [screen, setScreen] = useState<'title' | 'guide' | 'transition' | 'exhibition'>('title')
  const [keepGuideDuringTransition, setKeepGuideDuringTransition] = useState(false)
  const [sessionType, setSessionType] = useState<SessionType>('gallery')
  const [escapeState, setEscapeState] = useState<GameEvents['escape:changed'] | null>(null)
  const [cluesOpen, setCluesOpen] = useState(false)

  useEffect(() => {
    const offEscape = bus.on('escape:changed', (state) => setEscapeState(state))
    const offClues = bus.on('clues:open', () => {
      if (sessionType === 'escape' && screen === 'exhibition') setCluesOpen(true)
    })
    const offMode = bus.on('mode:changed', ({ to }) => {
      if (to === 'attract') {
        setEscapeState(null)
        setCluesOpen(false)
      }
    })
    return () => {
      offEscape()
      offClues()
      offMode()
    }
  }, [bus, screen, sessionType])

  useEffect(() => {
    if (screen !== 'transition') return
    const guideTimeoutId = window.setTimeout(() => setKeepGuideDuringTransition(false), 1400)
    const exhibitionTimeoutId = window.setTimeout(() => setScreen('exhibition'), 4800)
    return () => {
      window.clearTimeout(guideTimeoutId)
      window.clearTimeout(exhibitionTimeoutId)
    }
  }, [screen])

  const startAttract = (playerName: string) => {
    onStartAttract(playerName)
    setKeepGuideDuringTransition(true)
    setScreen('transition')
  }

  const returnToTitle = useCallback(() => {
    onReturnTitle()
    game.setSessionType('gallery')
    setSessionType('gallery')
    setEscapeState(null)
    setCluesOpen(false)
    setKeepGuideDuringTransition(false)
    setScreen('title')
  }, [game, onReturnTitle])

  useEffect(() => {
    if (
      screen !== 'exhibition'
      || (escapeState?.status !== 'escaped' && escapeState?.status !== 'bad-end')
    ) return
    const timeoutId = window.setTimeout(returnToTitle, ESCAPE_END_RESET_MS)
    return () => window.clearTimeout(timeoutId)
  }, [escapeState?.status, returnToTitle, screen])

  return (
    <>
      {/* 水滴は字幕より奥に置く（字幕がぼけないように） */}
      <LensSplash bus={bus} />
      <Broadcast bus={bus} />
      <Progress bus={bus} sessionType={sessionType} />
      {screen === 'exhibition' && (
        <EscapeOverlay
          state={escapeState}
          puzzle={getEscapePuzzle()}
          cluesOpen={cluesOpen}
          onCloseClues={() => setCluesOpen(false)}
          onRetry={() => {
            setCluesOpen(false)
            onRetry()
          }}
        />
      )}
      {debug && screen === 'exhibition' && sessionType === 'gallery' && (
        <DevPanel bus={bus} clock={clock} game={game} />
      )}
      {screen === 'title' && (
        <TitleScreen
          onStart={(type) => {
            game.setSessionType(type)
            setSessionType(type)
            setEscapeState(null)
            setCluesOpen(false)
            setScreen('guide')
          }}
        />
      )}
      {(screen === 'guide' || (screen === 'transition' && keepGuideDuringTransition)) && (
        <GuideScreen sessionType={sessionType} onAccept={startAttract} />
      )}
      {screen === 'transition' && <WelcomeTransition />}
      {screen === 'exhibition' && (
        <button className="return-to-title" type="button" onClick={returnToTitle}>
          タイトルへ戻る
        </button>
      )}
    </>
  )
}
