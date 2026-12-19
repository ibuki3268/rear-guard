import type { ExhibitId, Rng } from '../contracts'
import type { Specimen } from '../data/api'

interface EscapeExhibit {
  id: ExhibitId
  specimen: Specimen
  orderCode: number
  clickCode: number
}

const ESCAPE_EXHIBITS: readonly EscapeExhibit[] = [
  {
    id: 'dino',
    specimen: {
      name: '触りすぎ恐竜',
      scientificName: 'Continua frictionis',
      features: '触れられると顎を開き、館内放送を怒らせる。',
      diet: '来館者の好奇心',
      danger: 3,
    },
    orderCode: 0,
    clickCode: 2,
  },
  {
    id: 'vase',
    specimen: {
      name: '注意された壺',
      scientificName: 'Vasa admonitus',
      features: '触れると小さい壺を増やし、警告を増幅する。',
      diet: '館内放送',
      danger: 2,
    },
    orderCode: 1,
    clickCode: 5,
  },
  {
    id: 'statue',
    specimen: {
      name: 'お触り記録像',
      scientificName: 'Statua tactilis',
      features: '来館者の動きを追い、くしゃみを再現する。',
      diet: '静かな注目',
      danger: 1,
    },
    orderCode: 2,
    clickCode: 1,
  },
  {
    id: 'aquarium',
    specimen: {
      name: '水槽の監視魚',
      scientificName: 'Piscis speculator',
      features: 'ガラス越しの指先を見つけると群れで集まる。',
      diet: '指さしと小さな波紋',
      danger: 2,
    },
    orderCode: 3,
    clickCode: 4,
  },
  {
    id: 'painting',
    specimen: {
      name: '額縁の鼻長伯爵',
      scientificName: 'Comes nasutus',
      features: '注目を浴びるほど鼻が少しずつ伸びる。',
      diet: '視線と館内放送',
      danger: 2,
    },
    orderCode: 4,
    clickCode: 0,
  },
]

if (ESCAPE_EXHIBITS.length !== 5) {
  throw new Error(`脱出謎には5作品が必要です（現在${ESCAPE_EXHIBITS.length}作品）`)
}
if (new Set(ESCAPE_EXHIBITS.map(({ id }) => id)).size !== ESCAPE_EXHIBITS.length) {
  throw new Error('脱出謎の展示IDが重複しています')
}

export interface EscapePuzzleEntry {
  id: ExhibitId
  specimen: Specimen
  order: number
  clickCount: number
  orderCode: number
  orderKey: number
  clickCode: number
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

export function createEscapePuzzle(rng: Rng): EscapePuzzle {
  const order = ESCAPE_EXHIBITS.map(({ id }) => id)
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(rng, 0, i)
    const swap = order[i]
    order[i] = order[j]
    order[j] = swap
  }

  const entries = ESCAPE_EXHIBITS.map(({ id, specimen, orderCode, clickCode }) => {
    const orderIndex = order.indexOf(id)
    const clickCount = randomInt(rng, 2, 7)

    return {
      id,
      specimen,
      order: orderIndex + 1,
      clickCount,
      orderCode,
      orderKey: mod(orderIndex - orderCode, 5),
      clickCode,
      clickKey: mod(clickCount - 2 - clickCode, 6),
    }
  })

  return { entries, orderedIds: order }
}
