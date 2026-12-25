import { REGION_BY_ID } from '../data/regions'
import type { Category, Place } from '../data/types'
import type { Trip } from './storage'
import type { Focus } from './plan-types'
import { eventStatus } from './event-dates'
import { closedForHoliday } from './holidays'
import { dayOfWeek, dayOfYear, monthOf } from './time'
import { type DayWeather, type Forecast, outdoorScore, summitHigh, weatherFor } from './weather'

export const HOME_REGION = 'upper-valley'

export const FOOD: Category[] = ['farm', 'maple', 'cheese', 'seafood', 'restaurant', 'brewery']

const BASE: Record<Category, number> = {
  hike: 1.0,
  scenic: 0.8,
  coast: 0.85,
  town: 0.8,
  museum: 0.7,
  historic: 0.8,
  farm: 0.75,
  maple: 0.8,
  cheese: 0.7,
  seafood: 0.9,
  restaurant: 0.7,
  brewery: 0.6,
  winter: 0.75,
  event: 1.0,
}

const FOCUS: Record<Focus, Partial<Record<Category, number>>> = {
  any: {},
  outdoors: { hike: 1.5, scenic: 1.3, coast: 1.3, winter: 1.4 },
  food: { farm: 1.6, maple: 1.6, cheese: 1.6, seafood: 1.6, restaurant: 1.5, brewery: 1.4 },
  towns: { town: 1.5, historic: 1.5, museum: 1.4 },
  events: { event: 2.0 },
}

export interface History {
  visitedPlaces: Set<string>
  regionVisits: Record<string, number>
  statesVisited: Set<string>
}

export function buildHistory(trips: Trip[]): History {
  const visitedPlaces = new Set<string>()
  const regionVisits: Record<string, number> = {}
  const statesVisited = new Set<string>()
  for (const t of trips) {
    t.placeIds.forEach((id) => visitedPlaces.add(id))
    ;(t.foundPlaces ?? []).forEach((p) => visitedPlaces.add(p.id))
    for (const r of new Set(t.regionIds)) {
      regionVisits[r] = (regionVisits[r] ?? 0) + 1
      const st = REGION_BY_ID[r]?.state
      if (st) statesVisited.add(st)
    }
  }
  return { visitedPlaces, regionVisits, statesVisited }
}

export function isAvailable(p: Place, iso: string): boolean {
  if (p.months && !p.months.includes(monthOf(iso))) return false
  if (closedForHoliday(p, iso)) return false
  if (p.window) return eventStatus(p, iso) !== 'off'
  return !p.days || p.days.includes(dayOfWeek(iso))
}

/**
 * Closeness to peak fall color (0-1). Peak arrives first in the north and the mountains,
 * then moves south and toward the coast.
 */
export function foliageLevel(p: Place, iso: string): number {
  const zone = REGION_BY_ID[p.region]?.zone
  let peak: number // day of year
  if (zone === 'mountain' || p.lat >= 44.3) peak = 274 // ~Oct 1
  else if (zone === 'coast' || p.lat < 42.5) peak = 293 // ~Oct 20
  else if (p.lat >= 43.5) peak = 281 // ~Oct 8
  else peak = 287 // ~Oct 14
  const diff = dayOfYear(iso) - peak
  return Math.exp(-((diff / 9) ** 2))
}

export function hikeMinutes(p: Place): number {
  if (!p.hike) return p.durationMin
  // About 1.6 mph on the trail, plus 30 min per 1,000 ft of climbing, plus a summit break.
  const mins = (p.hike.miles / 1.8) * 60 + (p.hike.gainFt / 1000) * 30 + (p.hike.miles > 2 ? 30 : 10)
  return Math.round(mins / 5) * 5
}

export function stopMinutes(p: Place): number {
  if (!(p.hike && p.category === 'hike')) return p.durationMin
  // For hikes Claude found, trust whichever estimate is longer.
  return p.source === 'claude' ? Math.max(hikeMinutes(p), p.durationMin) : hikeMinutes(p)
}

export interface PlaceScore {
  place: Place
  score: number
  weather: DayWeather
  reasons: string[]
  warnings: string[]
}

export function scorePlace(p: Place, iso: string, focus: Focus, forecast: Forecast | null, history: History): PlaceScore {
  const region = REGION_BY_ID[p.region]
  const w = weatherFor(iso, region, forecast)
  const ws = outdoorScore(w)
  const m = monthOf(iso)
  const reasons: string[] = []
  const warnings: string[] = []
  let s = BASE[p.category]

  if (p.hike?.difficulty === 'easy' && p.category === 'hike') s *= 0.75
  if (p.hike?.difficulty === 'strenuous') s *= 1.1

  s *= FOCUS[focus][p.category] ?? 1

  // Weather
  if (p.setting === 'outdoor') s *= 0.2 + 0.8 * ws
  else if (p.setting === 'mixed') s *= 0.55 + 0.45 * ws
  else s *= 1 + (1 - ws) * 0.35
  if (p.setting !== 'indoor' && ws >= 0.85 && w.source === 'forecast') reasons.push(`Good weather there: ${w.hi}°F and ${w.code <= 1 ? 'clear' : 'mostly dry'}`)
  if (p.setting === 'indoor' && ws < 0.5) reasons.push('A good indoor pick for a wet day')

  // Mountains
  const winterish = m >= 11 || m <= 4
  if (p.hike) {
    const top = p.hike.summitFt ?? 0
    if (top >= 3000) {
      const sh = summitHigh(w, top)
      if (p.hike.aboveTreeline && (w.gustMph >= 40 || sh < 10)) {
        s *= 0.45
        warnings.push(`Exposed summit: about ${sh}°F with gusts near ${w.gustMph} mph in the valleys, and stronger up high.`)
      }
      if (winterish && top >= 3500) {
        s *= 0.85
        warnings.push('Winter conditions above about 3,000 ft: bring microspikes or snowshoes and extra layers, and plan an early turnaround.')
      }
      if (top >= 4000 && (w.code === 45 || w.code === 48 || w.precipProb >= 60)) {
        s *= 0.7
        warnings.push('The summit views will probably be fogged in.')
      }
    }
    if ((m === 11 && dayOfYear(iso) >= 305) || (m === 12 && dayOfYear(iso) <= 345)) {
      warnings.push('Deer hunting season: wear blaze orange on the trail.')
    }
  }

  // Seasons
  const tags = new Set(p.tags)
  if ((m === 9 || m === 10) && (tags.has('apples') || tags.has('orchard') || tags.has('cider donuts'))) {
    s *= 1.35
    reasons.push('Apple season')
  }
  if (m === 3 && (p.category === 'maple' || tags.has('maple'))) {
    s *= 1.4
    reasons.push('Sugaring season: the sap is running')
  }
  if (m === 12 && (tags.has('christmas trees') || tags.has('holiday'))) {
    s *= 1.25
    reasons.push('Holiday season')
  }
  if (p.category === 'winter') {
    s *= m === 1 || m === 2 ? 1.25 : 0.8
    warnings.push('Check the current snow and grooming report before you go.')
  }
  if ((p.category === 'coast' || p.category === 'seafood') && m >= 6 && m <= 9) s *= 1.15
  if ((tags.has('lake') || tags.has('lake cruise')) && m >= 6 && m <= 8) s *= 1.1
  if (tags.has('foliage') || (p.setting === 'outdoor' && (p.category === 'scenic' || p.category === 'hike'))) {
    const f = foliageLevel(p, iso)
    if (f > 0.15) {
      s *= 1 + 0.7 * f * (tags.has('foliage') ? 1 : 0.5)
      if (f > 0.55) reasons.push('Fall color should be near peak here')
    }
  }
  if (p.window) {
    s *= 1.5
    reasons.push(eventStatus(p, iso) === 'confirmed' ? 'Happening on this date' : "Usually held around this date; check this year's dates")
  }
  if (tags.has('hawk watch') && m === 9) {
    s *= 1.2
    reasons.push('Hawk migration peaks in mid-September')
  }

  // What you have and haven't seen. The Upper Valley is home turf, not a day trip.
  if (history.visitedPlaces.has(p.id)) {
    s *= 0.3
  } else if (p.region === HOME_REGION) {
    if (!p.window) s *= 0.8
  } else {
    const n = history.regionVisits[p.region] ?? 0
    if (n === 0) {
      s *= 1.25
    } else {
      s *= 1 / (1 + 0.3 * n)
    }
    if (!history.statesVisited.has(region.state)) s *= 1.1
  }

  if (p.note) warnings.push(p.note)

  return { place: p, score: s, weather: w, reasons, warnings }
}
