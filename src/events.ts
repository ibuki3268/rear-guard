// 型付きのイベントバス。展示物・状態遷移・画面はこれを通して話す。
// 受け手が例外を投げても他の受け手と描画ループは止めない。

export type Handler<T> = (payload: T) => void
export type Unsubscribe = () => void

export interface EventBus<E extends object> {
  on<K extends keyof E>(type: K, handler: Handler<E[K]>): Unsubscribe
  once<K extends keyof E>(type: K, handler: Handler<E[K]>): Unsubscribe
  emit<K extends keyof E>(type: K, payload: E[K]): void
  /** 全購読を外す */
  clear(): void
}

export function createEventBus<E extends object>(
  onError: (error: unknown, type: keyof E) => void = defaultOnError,
): EventBus<E> {
  const handlers = new Map<keyof E, Set<Handler<never>>>()

  const on = <K extends keyof E>(type: K, handler: Handler<E[K]>): Unsubscribe => {
    let set = handlers.get(type)
    if (!set) {
      set = new Set()
      handlers.set(type, set)
    }
    set.add(handler as Handler<never>)
    return () => {
      set.delete(handler as Handler<never>)
    }
  }

  return {
    on,
    once(type, handler) {
      // 写し済みの一覧や再帰 emit から2回呼ばれないよう、登録ごとに発火済みを持つ
      let fired = false
      const off = on(type, (payload) => {
        if (fired) return
        fired = true
        off()
        handler(payload)
      })
      return off
    },
    emit(type, payload) {
      const set = handlers.get(type)
      if (!set) return
      // 配信中の購読解除・追加に影響されないよう写してから回す
      for (const handler of [...set]) {
        try {
          ;(handler as Handler<typeof payload>)(payload)
        } catch (error) {
          onError(error, type)
        }
      }
    },
    clear() {
      handlers.clear()
    },
  }
}

function defaultOnError(error: unknown, type: PropertyKey): void {
  console.error(`[events] handler for "${String(type)}" threw`, error)
}
