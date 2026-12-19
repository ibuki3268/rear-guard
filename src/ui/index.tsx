// React の画面のまとめ役。放送・進捗・結果などの部品をここで並べる。
// Three.js には触らず、イベントだけを見る。
//
// main.tsx からの使い方:
//   <Ui bus={events} clock={clock} debug={config.debug} game={game} />
import { useState } from 'react'
import type { Clock, GameEventBus } from '../contracts'
import type { GameFlow } from '../game'
import { Broadcast } from './Broadcast'
import { DevPanel } from './DevPanel'
import { LensSplash } from './LensSplash'
import { Progress } from './Progress'
import { TitleScreen } from './TitleScreen'

export function Ui({ bus, clock, debug, game, onStartAttract }: {
  bus: GameEventBus
  clock: Clock
  debug: boolean
  game: GameFlow
  onStartAttract(): void
}) {
  const [showTitle, setShowTitle] = useState(true)

  const startAttract = () => {
    onStartAttract()
    setShowTitle(false)
  }

  return (
    <>
      {/* 水滴は字幕より奥に置く（字幕がぼけないように） */}
      <LensSplash bus={bus} />
      <Broadcast bus={bus} />
      <Progress bus={bus} />
      {debug && !showTitle && <DevPanel bus={bus} clock={clock} game={game} />}
      {showTitle && <TitleScreen onStart={startAttract} />}
    </>
  )
}
