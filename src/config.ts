// 設定の集約。既定値をここに置き、URLクエリで上書きできる。
// 例: http://localhost:5173/?exposure=1.6&yaw=30&degrade=particles,shadows&seed=42&debug=1
// debug=2 は展示品を1点ずつ見る確認用ビューア（src/debug/viewer.ts）に切り替わる

export type DegradeStep = 'postprocess' | 'shadows' | 'particles' | 'resolution'

export interface Config {
  exposure: number
  look: {
    /** 左右の見回し ±度 */
    yawDeg: number
    /** 下向きの限界（度、負） */
    pitchMinDeg: number
    /** 上向きの限界（度） */
    pitchMaxDeg: number
    /** 視差の横移動 ±m */
    dollyM: number
    /** 前後の移動 ±m（ポインタ上部で近づき、下部で引く） */
    forwardM: number
    /** ATTRACT で見回す ±度 */
    attractYawDeg: number
    /** 追従の時定数 ms（指数減衰） */
    followTauMs: number
  }
  /** 性能が落ちたときに切る順番。先頭から落とす */
  degradeOrder: DegradeStep[]
  /** 無操作で ATTRACT に戻るまで ms */
  idleResetMs: number
  /** API のタイムアウト ms。超えたら同梱JSONへフォールバック */
  apiTimeoutMs: number
  /** 乱数の種。null なら起動時刻から決める */
  seed: number | null
  /** 開発用ボタンを出す（debugLevel >= 1） */
  debug: boolean
  /** 0 = 通常、1 = 開発用ボタン、2 = 展示品ビューア */
  debugLevel: number
}

export const defaultConfig: Readonly<Config> = {
  exposure: 1.2,
  look: {
    yawDeg: 45,
    pitchMinDeg: -12,
    pitchMaxDeg: 18,
    dollyM: 0.6,
    forwardM: 0.7,
    attractYawDeg: 30,
    followTauMs: 120,
  },
  degradeOrder: ['postprocess', 'shadows', 'particles', 'resolution'],
  idleResetMs: 30_000,
  apiTimeoutMs: 800,
  seed: null,
  debug: false,
  debugLevel: 0,
}

const DEGRADE_STEPS: readonly DegradeStep[] = ['postprocess', 'shadows', 'particles', 'resolution']

type NumberSetter = (c: Config, v: number) => void

/** クエリキー → 数値の上書き先 */
const numberKeys: Record<string, NumberSetter> = {
  exposure: (c, v) => (c.exposure = v),
  yaw: (c, v) => (c.look.yawDeg = v),
  pitchMin: (c, v) => (c.look.pitchMinDeg = v),
  pitchMax: (c, v) => (c.look.pitchMaxDeg = v),
  dolly: (c, v) => (c.look.dollyM = v),
  forward: (c, v) => (c.look.forwardM = v),
  attractYaw: (c, v) => (c.look.attractYawDeg = v),
  followTau: (c, v) => (c.look.followTauMs = v),
  idleReset: (c, v) => (c.idleResetMs = v),
  apiTimeout: (c, v) => (c.apiTimeoutMs = v),
  seed: (c, v) => (c.seed = Math.trunc(v)),
}

/**
 * 既定値に URL クエリを重ねた設定を返す。
 * 読めない値は警告して無視する（起動は止めない）。
 */
export function loadConfig(search: string): Readonly<Config> {
  const config = structuredClone(defaultConfig) as Config
  const params = new URLSearchParams(search)

  for (const [key, raw] of params) {
    // 継承プロパティ（__proto__ / constructor 等）を setter と取り違えない
    const setNumber = Object.hasOwn(numberKeys, key) ? numberKeys[key] : undefined
    if (setNumber) {
      const value = Number(raw)
      if (raw.trim() === '' || !Number.isFinite(value)) {
        console.warn(`[config] ${key}=${raw} は数値でないため無視`)
        continue
      }
      // 時定数は負だと追従が発散する。0 は「即追従」として許す
      if (key === 'followTau' && value < 0) {
        console.warn(`[config] ${key}=${raw} は負のため無視`)
        continue
      }
      // 0 以下だと毎フレーム無操作扱いになり、PLAY が即リセットされる
      // apiTimeout も 0 以下だと通信が始まる前に打ち切られ、常にフォールバックになる
      if ((key === 'idleReset' || key === 'apiTimeout') && value <= 0) {
        console.warn(`[config] ${key}=${raw} は 0 以下のため無視`)
        continue
      }
      setNumber(config, value)
    } else if (key === 'degrade') {
      const steps = raw.split(',').map((s) => s.trim())
      const valid = steps.filter((s): s is DegradeStep =>
        (DEGRADE_STEPS as readonly string[]).includes(s),
      )
      if (valid.length !== steps.length) {
        console.warn(`[config] degrade=${raw} に不明な項目があるため除外`)
      }
      config.degradeOrder = valid
    } else if (key === 'debug') {
      const level = raw === '' || raw === 'true' ? 1 : raw === 'false' ? 0 : Number(raw)
      if (!Number.isInteger(level) || level < 0) {
        console.warn(`[config] debug=${raw} は 0 以上の整数でないため無視`)
        continue
      }
      config.debugLevel = level
      config.debug = level >= 1
    }
  }

  return deepFreeze(config)
}

function deepFreeze<T>(obj: T): Readonly<T> {
  if (obj && typeof obj === 'object') {
    for (const value of Object.values(obj)) deepFreeze(value)
    Object.freeze(obj)
  }
  return obj
}
