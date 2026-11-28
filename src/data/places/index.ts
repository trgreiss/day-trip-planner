import type { Place } from '../types'
import { SOUTHERN_PLACES } from './ma-ct-ri'
import { ME_PLACES } from './me'
import { NH_PLACES } from './nh'
import { VT_PLACES } from './vt'

export const PLACES: Place[] = [...NH_PLACES, ...VT_PLACES, ...ME_PLACES, ...SOUTHERN_PLACES]

export const PLACE_BY_ID: Record<string, Place> = Object.fromEntries(PLACES.map((p) => [p.id, p]))
