// React の画面のまとめ役。放送・進捗・結果などの部品をここで並べる。
// Three.js には触らず、イベントだけを見る。
//
// main.tsx からの使い方:
//   <Ui bus={events} clock={clock} debug={config.debug} game={game} />
import type { Clock, GameEventBus } from '../contracts'
import type { GameFlow } from '../game'
import { Broadcast } from './Broadcast'
import { DevPanel } from './DevPanel'
import { Progress } from './Progress'

export function Ui({ bus, clock, debug, game }: {
  bus: GameEventBus
  clock: Clock
  debug: boolean
  game: GameFlow
}) {
  return (
    <>
      <Broadcast bus={bus} />
      <Progress bus={bus} />
      {debug && <DevPanel bus={bus} clock={clock} game={game} />}
    </>
  )
}
