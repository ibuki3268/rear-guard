import fallbackLinesData from '../../api/data/lines.json'
import fallbackSpecimens from '../../api/data/specimen.json'

export interface Line {
  tag: string
  anger: number
  text: string
}

export const bundledLines: Line[] = fallbackLinesData as Line[]

export interface Specimen {
  name: string
  scientificName: string
  features: string
  diet: string
  danger: number
}

export const bundledSpecimens: Specimen[] = fallbackSpecimens as Specimen[]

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

async function requestJson<T>(url: string, timeoutMs: number, init?: RequestInit): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    return await readJson<T>(response)
  } finally {
    clearTimeout(timer)
  }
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
    return await requestJson<Line[]>(`/api/v1/lines${query}`, timeoutMs)
  } catch (error) {
    console.warn('[api] lines fallback', error)
    return tag
      ? bundledLines.filter((line) => line.tag === tag)
      : bundledLines
  }
}

export async function fetchSpecimen(seed: number, timeoutMs = 800): Promise<Specimen> {
  try {
    return await requestJson<Specimen>(
      `/api/v1/specimen?seed=${encodeURIComponent(String(seed))}`,
      timeoutMs,
    )
  } catch (error) {
    console.warn('[api] specimen fallback', error)
    const index = seed % fallbackSpecimens.length
    return fallbackSpecimens[index]
  }
}

export async function fetchHealth(timeoutMs = 800): Promise<{ ok: boolean }> {
  return requestJson('/api/v1/health', timeoutMs)
}

export async function postLog(log: PlayLog, timeoutMs = 800): Promise<void> {
  try {
    await requestJson<{ ok: boolean }>('/api/v1/log', timeoutMs, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(log),
    })
  } catch (error) {
    console.warn('[api] log discarded', error)
  }
}
