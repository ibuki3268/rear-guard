// React の画面。放送・プレート・ボタン・画面切り替えだけを持つ。Three.js は触らない。
import { useEffect, useState } from 'react'
import type { GameEventBus } from './contracts'

export function Overlay({ bus }: { bus: GameEventBus }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => bus.on('broadcast', ({ text }) => setText(text)), [bus])
  if (!text) return null
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: '8%',
        textAlign: 'center',
        color: '#fff',
        font: '600 24px serif',
        textShadow: '0 2px 6px #000',
      }}
    >
      {text}
    </div>
  )
}
