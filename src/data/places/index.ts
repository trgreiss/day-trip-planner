import type { Place } from '../types'
import { SOUTHERN_PLACES } from './ma-ct-ri'
import { ME_PLACES } from './me'
import { NH_PLACES } from './nh'
import { NH_STATE_PARKS } from './nh-state-parks'
import { VT_PLACES } from './vt'

export const PLACES: Place[] = [...NH_PLACES, ...NH_STATE_PARKS, ...VT_PLACES, ...ME_PLACES, ...SOUTHERN_PLACES]

export const PLACE_BY_ID: Record<string, Place> = Object.fromEntries(PLACES.map((p) => [p.id, p]))

/**
 * Saved trips refer to places by id, so ids are permanent. To rename or retire a place,
 * map its old id here to the new one (or to the closest remaining place).
 */
export const PLACE_ID_ALIASES: Record<string, string> = {}

/** Current id for a stored place id, or null if it is unknown. */
export function resolvePlaceId(id: string): string | null {
  const current = PLACE_ID_ALIASES[id] ?? id
  return PLACE_BY_ID[current] ? current : null
}
