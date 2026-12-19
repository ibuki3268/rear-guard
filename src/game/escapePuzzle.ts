import { bundledSpecimens, type Specimen } from '../data/api'
import type { ExhibitId, Rng } from '../contracts'

const SPECIMEN_EXHIBITS: Readonly<Record<string, ExhibitId>> = {
  '触りすぎ恐竜': 'dino',
  '注意された壺': 'vase',
  'お触り記録像': 'statue',
  '水槽の監視魚': 'aquarium',
  '額縁の鼻長伯爵': 'painting',
}

export interface EscapePuzzleEntry {
  id: ExhibitId
  specimen: Specimen
  order: number
  clickCount: number
  orderKey: number
  clickKey: number
}

export interface EscapePuzzle {
  entries: readonly EscapePuzzleEntry[]
  orderedIds: readonly ExhibitId[]
}

function randomInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng.next() * (max - min + 1))
}

function mod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor
}

function textLength(text: string): number {
  return Array.from(text).length
}

export function createEscapePuzzle(rng: Rng): EscapePuzzle {
  const mapped = bundledSpecimens.map((specimen) => {
    const id = SPECIMEN_EXHIBITS[specimen.name]
    if (!id) throw new Error(`脱出謎の展示IDが未定義です: ${specimen.name}`)
    return { id, specimen }
  })

  if (mapped.length !== 5) {
    throw new Error(`脱出謎には5作品が必要です（現在${mapped.length}作品）`)
  }

  const order = mapped.map(({ id }) => id)
  if (new Set(order).size !== 5) throw new Error('脱出謎の展示IDが重複しています')
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(rng, 0, i)
    const swap = order[i]
    order[i] = order[j]
    order[j] = swap
  }

  const entries = mapped.map(({ id, specimen }) => {
    const orderIndex = order.indexOf(id)
    const clickCount = randomInt(rng, 2, 7)
    const dietLength = textLength(specimen.diet)
    const featureLength = textLength(specimen.features)

    return {
      id,
      specimen,
      order: orderIndex + 1,
      clickCount,
      orderKey: mod(orderIndex - (dietLength % 5), 5),
      clickKey: mod(clickCount - 2 - (featureLength % 6), 6),
    }
  })

  return { entries, orderedIds: order }
}
