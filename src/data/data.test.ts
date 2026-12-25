import { describe, expect, it } from 'vitest'
import { haversineMi } from '../lib/geo'
import { PLACES } from './places'
import { HOME, REGION_BY_ID, REGIONS } from './regions'

describe('place data', () => {
  it('has unique ids', () => {
    const ids = PLACES.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('references real regions and stays in New England', () => {
    for (const p of PLACES) {
      expect(REGION_BY_ID[p.region], p.id).toBeDefined()
      expect(p.lat, p.id).toBeGreaterThan(41)
      expect(p.lat, p.id).toBeLessThan(45.4)
      expect(p.lon, p.id).toBeGreaterThan(-73.8)
      expect(p.lon, p.id).toBeLessThan(-69.5)
    }
  })

  it('keeps every place within a 3-hour one-way drive', () => {
    for (const p of PLACES) expect(p.driveMin, p.id).toBeLessThanOrEqual(180)
  })

  it('has drive times consistent with distance from Lebanon', () => {
    for (const p of PLACES) {
      const mi = haversineMi(HOME.lat, HOME.lon, p.lat, p.lon)
      // Implied straight-line speed should be plausible: 15–55 mph.
      const mph = mi / (p.driveMin / 60)
      expect(mph, `${p.id}: ${mi.toFixed(0)} mi in ${p.driveMin} min`).toBeGreaterThan(12)
      expect(mph, `${p.id}: ${mi.toFixed(0)} mi in ${p.driveMin} min`).toBeLessThan(58)
    }
  })

  it('places sit near their region', () => {
    for (const p of PLACES) {
      const r = REGION_BY_ID[p.region]
      const mi = haversineMi(r.lat, r.lon, p.lat, p.lon)
      expect(mi, `${p.id} is ${mi.toFixed(0)} mi from ${r.id}`).toBeLessThan(r.radiusMi + 45)
    }
  })

  it('uses valid months, days, hours and windows', () => {
    for (const p of PLACES) {
      p.months?.forEach((m) => expect(m >= 1 && m <= 12, p.id).toBe(true))
      p.days?.forEach((d) => expect(d >= 0 && d <= 6, p.id).toBe(true))
      if (p.open) expect(p.open, p.id).toMatch(/^\d\d:\d\d$/)
      if (p.close) expect(p.close, p.id).toMatch(/^\d\d:\d\d$/)
      if (p.window) p.window.forEach((w) => expect(w, p.id).toMatch(/^\d\d-\d\d$/))
      for (const [year, ranges] of Object.entries(p.dates ?? {})) {
        expect(year, p.id).toMatch(/^20\d\d$/)
        for (const [start, end] of ranges) {
          expect(start, p.id).toMatch(/^\d\d-\d\d$/)
          expect(end, p.id).toMatch(/^\d\d-\d\d$/)
          expect(start <= end, `${p.id} ${year}: list a run past New Year as two ranges`).toBe(true)
        }
      }
      if (p.rule || p.dates) expect(p.window, `${p.id} has event dates but no window`).toBeDefined()
      if (p.category === 'event') expect(p.window, `${p.id} event needs a window`).toBeDefined()
    }
  })

  it('covers every region and all six states', () => {
    for (const r of REGIONS) expect(PLACES.some((p) => p.region === r.id), r.id).toBe(true)
    expect(new Set(PLACES.map((p) => p.state)).size).toBe(6)
  })
})
