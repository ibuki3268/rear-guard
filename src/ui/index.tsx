// React の画面のまとめ役。放送・進捗・結果などの部品をここで並べる。
// Three.js には触らず、イベントだけを見る。
//
// main.tsx からの使い方:
//   <Ui bus={events} clock={clock} debug={config.debug} game={game} />
import { useEffect, useState } from 'react'
import type { Clock, GameEventBus } from '../contracts'
import type { GameFlow } from '../game'
import { Broadcast } from './Broadcast'
import { DevPanel } from './DevPanel'
import { GuideScreen } from './GuideScreen'
import { LensSplash } from './LensSplash'
import { Progress } from './Progress'
import { TitleScreen } from './TitleScreen'
import { WelcomeTransition } from './WelcomeTransition'

export function Ui({ bus, clock, debug, game, onStartAttract }: {
  bus: GameEventBus
  clock: Clock
  debug: boolean
  game: GameFlow
  onStartAttract(): void
}) {
  const [screen, setScreen] = useState<'title' | 'guide' | 'transition' | 'exhibition'>('title')
  const [keepGuideDuringTransition, setKeepGuideDuringTransition] = useState(false)

  useEffect(() => {
    if (screen !== 'transition') return
    const guideTimeoutId = window.setTimeout(() => setKeepGuideDuringTransition(false), 1400)
    const exhibitionTimeoutId = window.setTimeout(() => setScreen('exhibition'), 4800)
    return () => {
      window.clearTimeout(guideTimeoutId)
      window.clearTimeout(exhibitionTimeoutId)
    }
  }, [screen])

  const startAttract = () => {
    onStartAttract()
    setKeepGuideDuringTransition(true)
    setScreen('transition')
  }

  return (
    <>
      {/* 水滴は字幕より奥に置く（字幕がぼけないように） */}
      <LensSplash bus={bus} />
      <Broadcast bus={bus} />
      <Progress bus={bus} />
      {debug && screen === 'exhibition' && <DevPanel bus={bus} clock={clock} game={game} />}
      {screen === 'title' && <TitleScreen onStart={() => setScreen('guide')} />}
      {(screen === 'guide' || (screen === 'transition' && keepGuideDuringTransition)) && (
        <GuideScreen onAccept={startAttract} />
      )}
      {screen === 'transition' && <WelcomeTransition />}
    </>
  )
}
