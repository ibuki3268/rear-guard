// React の画面のまとめ役。放送・進捗・結果などの部品をここで並べる。
// Three.js には触らず、イベントだけを見る。
//
// main.tsx からの使い方:
//   <Ui bus={events} clock={clock} debug={config.debug} touch={(id) => game.touch(id)} reset={() => game.reset()} />
import type { Clock, ExhibitId, GameEventBus } from '../contracts'
import { Broadcast } from './Broadcast'
import { DevPanel } from './DevPanel'
import { Progress } from './Progress'

export function Ui({
  bus,
  clock,
  debug,
  touch,
  reset,
}: {
  bus: GameEventBus
  clock: Clock
  debug: boolean
  /** 開発用ボタンの「触る」が呼ぶ。本物のクリックと同じ game.touch を渡す */
  touch: (id: ExhibitId) => void
  /** 開発用ボタンの「呼び込みへ」が呼ぶ。game.reset を渡す */
  reset: () => void
}) {
  return (
    <>
      <Broadcast bus={bus} />
      <Progress bus={bus} />
      {debug && <DevPanel bus={bus} clock={clock} touch={touch} reset={reset} />}
    </>
  )
}
