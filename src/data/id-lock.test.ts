import { describe, expect, it } from 'vitest'
import lock from './id-lock.json'
import { PLACE_BY_ID, resolvePlaceId } from './places'
import { REGION_BY_ID, resolveRegionId } from './regions'

// Saved trips refer to these ids. If this fails, you renamed or removed a place or region.
// Put the id back, or add an alias (PLACE_ID_ALIASES / REGION_ID_ALIASES) to its replacement.
// When adding new places, append their ids to id-lock.json.
describe('permanent ids', () => {
  it('every shipped place id still resolves', () => {
    for (const id of lock.places) expect(resolvePlaceId(id), id).not.toBeNull()
  })
  it('every shipped region id still resolves', () => {
    for (const id of lock.regions) expect(resolveRegionId(id), id).not.toBeNull()
  })
  it('every current id is in the lock file', () => {
    for (const id of Object.keys(PLACE_BY_ID)) expect(lock.places, `add "${id}" to id-lock.json`).toContain(id)
    for (const id of Object.keys(REGION_BY_ID)) expect(lock.regions, `add "${id}" to id-lock.json`).toContain(id)
  })
})
