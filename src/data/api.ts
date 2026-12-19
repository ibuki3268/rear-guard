import fallbackLines from './lines.json'

export interface Line {
  tag: string
  anger: number
  text: string
}

export interface Specimen {
  name: string
  scientificName: string
  features: string
  diet: string
  danger: number
}

export interface PlayLog {
  event: string
  exhibit?: string
  anger: number
  elapsed_ms: number
}

interface ApiErrorBody {
  error?: {
    code?: string
    message?: string
  }
}

function timeoutFetch(url: string, timeoutMs: number, init?: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  return fetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer))
}

async function readJson<T>(response: Response): Promise<T> {
  const value = await response.json() as T | ApiErrorBody
  if (!response.ok) {
    const apiError = (value as ApiErrorBody).error
    throw new Error(apiError?.message ?? `API request failed: ${response.status}`)
  }
  return value as T
}

export async function fetchLines(tag?: string, timeoutMs = 800): Promise<Line[]> {
  const query = tag ? `?tag=${encodeURIComponent(tag)}` : ''
  try {
    return await readJson<Line[]>(await timeoutFetch(`/api/v1/lines${query}`, timeoutMs))
  } catch (error) {
    console.warn('[api] lines fallback', error)
    return fallbackLines as Line[]
  }
}

export async function fetchSpecimen(seed: number, timeoutMs = 800): Promise<Specimen> {
  try {
    return await readJson<Specimen>(
      await timeoutFetch(`/api/v1/specimen?seed=${encodeURIComponent(String(seed))}`, timeoutMs),
    )
  } catch (error) {
    console.warn('[api] specimen fallback', error)
    return {
      name: '触りすぎ恐竜',
      scientificName: 'Continua frictionis',
      features: '触れられると反応する',
      diet: '来館者の好奇心',
      danger: 3,
    }
  }
}

export async function fetchHealth(timeoutMs = 800): Promise<{ ok: boolean }> {
  return readJson(await timeoutFetch('/api/v1/health', timeoutMs))
}

export async function postLog(log: PlayLog, timeoutMs = 800): Promise<void> {
  try {
    await readJson<{ ok: boolean }>(
      await timeoutFetch('/api/v1/log', timeoutMs, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(log),
      }),
    )
  } catch (error) {
    console.warn('[api] log discarded', error)
  }
}
