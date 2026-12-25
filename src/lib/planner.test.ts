import { describe, expect, it } from 'vitest'
import { PLACE_BY_ID } from '../data/places'
import { REGIONS } from '../data/regions'
import { MAX_TOTAL_DRIVE_MIN, getDaylight, maxOneWayMinutes } from './daylight'
import { buildContext, itineraryFromIds, matchDestinations, planWithRules, unavailableDestinations, validSet } from './planner'
import { LATEST_RETURN } from './schedule'
import { buildHistory, foliageLevel, hikeMinutes, isAvailable } from './scoring'
import { inWindow } from './time'
import type { DayWeather, Forecast } from './weather'

const noHistory = buildHistory([])

function uniformForecast(iso: string, w: Partial<DayWeather>, overrides: Record<string, Partial<DayWeather>> = {}): Forecast {
  const f: Forecast = {}
  for (const r of REGIONS) {
    f[r.id] = { [iso]: { code: 1, hi: 60, lo: 40, precipProb: 0, precipIn: 0, snowIn: 0, gustMph: 15, source: 'forecast', ...w, ...overrides[r.id] } }
  }
  return f
}

describe('daylight', () => {
  it('is short in December and long in June', () => {
    expect(getDaylight('2026-12-21', 43.64, -72.25).hours).toBeLessThan(9.3)
    expect(getDaylight('2026-06-21', 43.64, -72.25).hours).toBeGreaterThan(15)
  })
  it('limits reach by season', () => {
    expect(maxOneWayMinutes(9)).toBe(120)
    expect(maxOneWayMinutes(15.4)).toBe(180)
    expect(maxOneWayMinutes(9, 90)).toBe(90)
  })
})

describe('helpers', () => {
  it('handles windows across New Year', () => {
    expect(inWindow('2026-12-31', ['11-27', '01-01'])).toBe(true)
    expect(inWindow('2027-01-01', ['11-27', '01-01'])).toBe(true)
    expect(inWindow('2026-11-15', ['11-27', '01-01'])).toBe(false)
  })
  it('estimates hike times sensibly', () => {
    const franconia = hikeMinutes(PLACE_BY_ID['franconia-ridge'])
    expect(franconia).toBeGreaterThan(6 * 60)
    expect(franconia).toBeLessThan(9 * 60)
  })
  it('peaks foliage in early October up north', () => {
    expect(foliageLevel(PLACE_BY_ID['kancamagus'], '2026-10-02')).toBeGreaterThan(0.8)
    expect(foliageLevel(PLACE_BY_ID['kancamagus'], '2026-11-20')).toBeLessThan(0.05)
  })
  it('respects seasons and open days', () => {
    expect(isAvailable(PLACE_BY_ID['tuckerman'], '2026-12-05')).toBe(false)
    expect(isAvailable(PLACE_BY_ID['tuckerman'], '2026-07-11')).toBe(true)
    expect(isAvailable(PLACE_BY_ID['norwich-farmers-market'], '2026-07-11')).toBe(true) // Saturday
    expect(isAvailable(PLACE_BY_ID['norwich-farmers-market'], '2026-07-12')).toBe(false)
  })
})

describe('state parks', () => {
  it('finds New Hampshire parks by their official names, including ones listed under a trail', () => {
    const expected: Record<string, string> = {
      'Cardigan Mountain State Park': 'mt-cardigan',
      'Miller State Park': 'pack-monadnock',
      'Monadnock State Park': 'monadnock',
      'Mount Washington State Park': 'auto-road',
      'Odiorne Point State Park': 'odiorne-point',
      'Winslow State Park': 'mt-kearsarge',
      'Rollins State Park': 'rollins-state-park',
      'Franconia Notch State Park': 'franconia-notch-state-park',
    }
    for (const [name, id] of Object.entries(expected)) expect([...matchDestinations([name]).placeIds], name).toEqual([id])
  })
  it('never plans two routes up the same summit in one day', () => {
    expect(validSet([PLACE_BY_ID['mt-kearsarge'], PLACE_BY_ID['rollins-state-park']])).toBe('The same summit twice')
    expect(validSet([PLACE_BY_ID['mt-kearsarge'], PLACE_BY_ID['wadleigh-state-park']])).toBeNull()
  })
})

describe('rule planner', () => {
  const dates = ['2026-01-17', '2026-03-21', '2026-06-20', '2026-10-03', '2026-11-28', '2026-12-12']
  for (const date of dates) {
    it(`returns 3 valid, distinct plans for ${date}`, () => {
      const ctx = buildContext({ date, departMin: 8 * 60, focus: 'any' }, uniformForecast(date, {}), noHistory, null)
      const plans = planWithRules(ctx)
      expect(plans).toHaveLength(3)
      const regions = plans.map((p) => p.regionIds[0])
      expect(new Set(regions).size).toBe(3)
      for (const p of plans) {
        expect(p.totalDriveMin).toBeLessThanOrEqual(MAX_TOTAL_DRIVE_MIN)
        expect(p.returnMin).toBeLessThanOrEqual(LATEST_RETURN)
        for (const s of p.stops) {
          const place = PLACE_BY_ID[s.placeId]
          expect(place.driveMin).toBeLessThanOrEqual(ctx.capMin)
          expect(isAvailable(place, date)).toBe(true)
          if (place.category === 'hike') {
            expect(s.endMin).toBeLessThanOrEqual(ctx.daylight.sunset)
            expect(s.startMin).toBeGreaterThanOrEqual(ctx.daylight.sunrise - 15)
          }
        }
      }
    })
  }

  it('moves outdoor plans away from a region with heavy rain and favors indoor picks when it rains everywhere', () => {
    const date = '2026-07-11'
    const rainy = uniformForecast(date, { code: 65, precipProb: 95, precipIn: 1.2 })
    const ctx = buildContext({ date, departMin: 8 * 60, focus: 'any' }, rainy, noHistory, null)
    const plans = planWithRules(ctx)
    const settings = plans.flatMap((p) => p.stops.map((s) => PLACE_BY_ID[s.placeId].setting))
    expect(settings.filter((s) => s === 'outdoor').length).toBeLessThan(settings.length / 2)

    // Sunny on the coast, storms inland: the coast should show up.
    const split = uniformForecast(date, { code: 95, precipProb: 90 }, {
      'me-south-coast': { code: 0, precipProb: 0 },
      'nh-seacoast': { code: 0, precipProb: 0 },
      portland: { code: 0, precipProb: 0 },
      'north-shore': { code: 0, precipProb: 0 },
    })
    const ctx2 = buildContext({ date, departMin: 8 * 60, focus: 'outdoors' }, split, noHistory, null)
    const coastal = planWithRules(ctx2).filter((p) => ['me-south-coast', 'nh-seacoast', 'portland', 'north-shore'].includes(p.regionIds[0]))
    expect(coastal.length).toBeGreaterThanOrEqual(1)
  })

  it('steers away from places already visited', () => {
    const date = '2026-10-03'
    const f = uniformForecast(date, {})
    const first = planWithRules(buildContext({ date, departMin: 480, focus: 'any' }, f, noHistory, null))
    const visited = first[0].stops.map((s) => s.placeId)
    const history = buildHistory([{ id: 't', date: '2026-09-01', title: 'x', placeIds: visited, customPlaces: [], foundPlaces: [], regionIds: first[0].regionIds, notes: '', rating: null, source: 'manual' }])
    const second = planWithRules(buildContext({ date, departMin: 480, focus: 'any' }, f, history, null))
    expect(second[0].stops.map((s) => s.placeId)).not.toEqual(visited)
  })

  it('builds all three plans around a named destination, even beyond the seasonal reach', () => {
    const date = '2026-12-12' // normal December reach is 2 hours; Portland is about 2h40
    const f = uniformForecast(date, {})
    const normal = buildContext({ date, departMin: 480, focus: 'any' }, f, noHistory, null)
    expect(normal.scores.has('portland-old-port')).toBe(false)

    const ctx = buildContext({ date, departMin: 480, focus: 'any', destinations: ['Portland'] }, f, noHistory, null)
    expect(ctx.capMin).toBe(180)
    const plans = planWithRules(ctx)
    expect(plans).toHaveLength(3)
    for (const p of plans) {
      expect(p.stops.some((s) => PLACE_BY_ID[s.placeId].region === 'portland')).toBe(true)
      expect(p.totalDriveMin).toBeLessThanOrEqual(MAX_TOTAL_DRIVE_MIN)
    }
    // The three options differ.
    expect(new Set(plans.map((p) => p.stops.map((s) => s.placeId).sort().join('|'))).size).toBe(3)
  })

  it('matches destinations by place or region name', () => {
    const m = matchDestinations(['Mt Monadnock', "Ben & Jerry's", 'berkshires', 'Narnia'])
    expect(m.placeIds.has('monadnock')).toBe(true)
    expect(m.placeIds.has('ben-jerrys')).toBe(true)
    expect(m.regionIds.has('berkshires')).toBe(true)
    expect(m.unmatched).toEqual(['Narnia'])
  })

  it('reports destinations that are closed on the date and plans around the ones that are open', () => {
    const date = '2026-12-12'
    const ctx = buildContext({ date, departMin: 480, focus: 'any', destinations: ['Flume Gorge', 'Littleton'] }, uniformForecast(date, {}), noHistory, null)
    expect(unavailableDestinations(ctx).map((p) => p.id)).toEqual(['flume-gorge'])
    const plans = planWithRules(ctx)
    expect(plans.length).toBeGreaterThan(0)
    expect(plans.every((p) => p.stops.some((s) => s.placeId === 'littleton' || PLACE_BY_ID[s.placeId].region === 'north-country'))).toBe(true)
  })

  it('falls back to open-ended plans when no destination matches the list', () => {
    const date = '2026-12-12'
    const ctx = buildContext({ date, departMin: 480, focus: 'any', destinations: ['Somewhere Unknown'] }, uniformForecast(date, {}), noHistory, null)
    expect(planWithRules(ctx)).toHaveLength(3)
  })

  it('rejects AI orders that break the rules', () => {
    const date = '2026-12-12'
    const ctx = buildContext({ date, departMin: 480, focus: 'any' }, uniformForecast(date, {}), noHistory, null)
    // Two far-apart places: Portland, ME (beyond the December reach) is not even a candidate.
    const r = itineraryFromIds(['portland-old-port', 'burlington'], ctx, {})
    expect(r.itinerary).toBeNull()
    const ok = itineraryFromIds(['woodstock-village', 'simon-pearce'], ctx, { title: 'Test' })
    expect(ok.itinerary?.title).toBe('Test')
  })
})
