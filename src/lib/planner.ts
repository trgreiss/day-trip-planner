import { PLACES, PLACE_BY_ID } from '../data/places'
import { HOME, REGIONS, REGION_BY_ID } from '../data/regions'
import type { Category, Place } from '../data/types'
import { type Daylight, getDaylight, maxOneWayMinutes } from './daylight'
import { haversineMi, legMinutes } from './geo'
import type { Itinerary, PlanRequest } from './plan-types'
import { permutations, type Schedule, schedule } from './schedule'
import { FOOD, HOME_REGION, type History, isAvailable, type PlaceScore, scorePlace } from './scoring'
import { fmtTime, hhmmToMin } from './time'
import type { Forecast } from './weather'

export interface PlanContext {
  req: PlanRequest
  daylight: Daylight
  capMin: number
  /** Curated places that are open and within reach on the date. */
  scores: Map<string, PlaceScore>
  /** Scores for off-list places Claude proposed (kept apart so the rule planner never picks them up). */
  extraScores: Map<string, PlaceScore>
  history: History
  forecast: Forecast | null
  /** Set when the user asked for specific destinations. */
  destinations: DestinationMatch | null
}

export interface DestinationMatch {
  terms: string[]
  /** Curated places that match a term by name. */
  placeIds: Set<string>
  /** Regions that match a term by name (e.g. "Stowe", "Berkshires", "White Mountains"). */
  regionIds: Set<string>
  /** Terms that matched nothing in the curated list. */
  unmatched: string[]
}

const norm = (s: string) =>
  ` ${s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/\bmt\.?\b/g, 'mount')
    .replace(/\bst\.?\b/g, 'saint')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `

/** Match free-text destinations against curated place and region names. */
export function matchDestinations(terms: string[]): DestinationMatch {
  const placeIds = new Set<string>()
  const regionIds = new Set<string>()
  const unmatched: string[] = []
  const match = (t: string): boolean => {
    let hit = false
    for (const p of PLACES) {
      const n = norm(p.name)
      // Whole-word containment either way: "Monadnock" matches "Mount Monadnock via White Dot & White Cross (Monadnock State Park)".
      if (n.includes(t) || (n.trim().length >= 6 && t.includes(n))) {
        placeIds.add(p.id)
        hit = true
      }
    }
    for (const r of REGIONS) {
      if (norm(r.name).includes(t)) {
        regionIds.add(r.id)
        hit = true
      }
    }
    return hit
  }
  for (const term of terms) {
    const t = norm(term)
    if (t.trim().length < 3) continue
    if (match(t)) continue
    // "Odiorne Point State Park" is listed as "Odiorne Point & Seacoast Science Center".
    const short = t.replace(/ state (park|beach|historic site) $/, ' ')
    if (short === t || short.trim().length < 3 || !match(short)) unmatched.push(term)
  }
  return { terms, placeIds, regionIds, unmatched }
}

/** The longest one-way drive the planner will ever propose (half of the 6-hour daily cap). */
export const ABSOLUTE_MAX_ONE_WAY = 180

export function buildContext(req: PlanRequest, forecast: Forecast | null, history: History, capOverride: number | null): PlanContext {
  const daylight = getDaylight(req.date, HOME.lat, HOME.lon)
  const terms = (req.destinations ?? []).filter((d) => d.trim())
  const destinations = terms.length ? matchDestinations(terms) : null
  // Named destinations override the seasonal reach preference; the 6-hour driving cap still applies.
  const capMin = destinations ? ABSOLUTE_MAX_ONE_WAY : maxOneWayMinutes(daylight.hours, capOverride)
  const scores = new Map<string, PlaceScore>()
  for (const p of PLACES) {
    if (p.driveMin > capMin || !isAvailable(p, req.date)) continue
    const s = scorePlace(p, req.date, req.focus, forecast, history)
    if (destinations?.placeIds.has(p.id)) {
      s.score *= 3
      s.reasons.unshift('One of your destinations')
    } else if (destinations?.regionIds.has(p.region)) {
      s.score *= 1.5
    }
    scores.set(p.id, s)
  }
  return { req, daylight, capMin, scores, extraScores: new Map(), history, forecast, destinations }
}

/** Destination places that exist in the curated list but can't be visited on this date. */
export function unavailableDestinations(ctx: PlanContext): Place[] {
  if (!ctx.destinations) return []
  return [...ctx.destinations.placeIds].filter((id) => !ctx.scores.has(id)).map((id) => PLACE_BY_ID[id])
}

export function getScore(ctx: PlanContext, id: string): PlaceScore | undefined {
  return ctx.scores.get(id) ?? ctx.extraScores.get(id)
}

// Typical minutes per straight-line mile from Lebanon, learned from the curated drive times.
let minutesPerMile: number | null = null
/** Estimated one-way drive from home, in minutes, for any point. */
export function homeDriveEstimate(lat: number, lon: number): number {
  if (minutesPerMile === null) {
    const ratios = PLACES.map((p) => p.driveMin / Math.max(5, haversineMi(HOME.lat, HOME.lon, p.lat, p.lon))).sort((a, b) => a - b)
    minutesPerMile = ratios[Math.floor(ratios.length * 0.6)] // a bit above the median: err on the slow side
  }
  return Math.round(haversineMi(HOME.lat, HOME.lon, lat, lon) * minutesPerMile + 5)
}

const NEW_ENGLAND = { minLat: 40.9, maxLat: 47.5, minLon: -73.75, maxLon: -66.9 }

/** Problems with a place Claude proposed from the web, or null if it is usable. Fills in a cautious drive time. */
export function checkFoundPlace(p: Place, ctx: PlanContext): string | null {
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return `${p.name}: missing coordinates`
  if (p.lat < NEW_ENGLAND.minLat || p.lat > NEW_ENGLAND.maxLat || p.lon < NEW_ENGLAND.minLon || p.lon > NEW_ENGLAND.maxLon) {
    return `${p.name}: its coordinates (${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}) are outside New England`
  }
  if (!REGION_BY_ID[p.region]) return `${p.name}: unknown region "${p.region}"`
  // Use the slower of Claude's estimate and ours.
  p.driveMin = Math.max(p.driveMin || 0, homeDriveEstimate(p.lat, p.lon))
  if (p.driveMin > ctx.capMin) return `${p.name}: about ${p.driveMin} minutes each way, beyond today's ${ctx.capMin}-minute reach`
  if (p.open && p.close && hhmmToMin(p.close) <= hhmmToMin(p.open)) return `${p.name}: closing time is before opening time`
  return null
}

const MEAL_TAGS = ['breakfast', 'lunch', 'dinner']
/** A sit-down meal (not a tasting room or a farm stand). */
const isMeal = (p: Place) => p.category === 'seafood' || p.category === 'restaurant' || MEAL_TAGS.some((t) => p.tags.includes(t))
/** Places that only make sense as breakfast. */
const breakfastOnly = (p: Place) => p.tags.includes('breakfast') && !p.tags.includes('lunch') && !p.tags.includes('dinner')

/** A "real" hike takes a good part of the day; one per day is plenty. */
export const isRealHike = (p: Place) => p.category === 'hike' && !!p.hike && (p.hike.miles >= 2.5 || p.hike.gainFt >= 800)

/** Two routes up the same mountain, such as Mount Kearsarge from Winslow and from Rollins State Park. */
const sameSummit = (a: Place, b: Place) =>
  !!a.hike?.summitFt && a.hike.summitFt === b.hike?.summitFt && haversineMi(a.lat, a.lon, b.lat, b.lon) < 5

/** Basic sanity rules for a set of stops, whoever proposed it. */
export function validSet(places: Place[]): string | null {
  if (places.filter(isRealHike).length > 1) return 'More than one big hike in a day'
  if (places.filter(isMeal).length > 2) return 'More than two meal stops'
  if (new Set(places.map((p) => p.id)).size !== places.length) return 'A place appears twice'
  if (places.some((a, i) => places.slice(i + 1).some((b) => sameSummit(a, b)))) return 'The same summit twice'
  const foodCats = places.filter((p) => FOOD.includes(p.category)).map((p) => p.category)
  if (new Set(foodCats).size !== foodCats.length) return 'Two food stops of the same kind'
  return null
}

function evaluate(s: Schedule, ctx: PlanContext, anchorId: string): number {
  let v = 0
  const mealStarts: number[] = []
  for (const st of s.stops) {
    const sc = getScore(ctx, st.placeId)?.score ?? 0
    v += st.placeId === anchorId ? sc : sc * 0.55
    const p = st.place ?? PLACE_BY_ID[st.placeId]
    if (isMeal(p)) {
      const t = st.startMin
      mealStarts.push(t)
      if (breakfastOnly(p)) {
        v += t <= 630 ? 0.25 : -0.5
      } else if ((t >= 660 && t <= 870) || (t >= 1020 && t <= 1200) || (p.tags.includes('breakfast') && t <= 630)) v += 0.25
      else v -= 0.3
    }
    if (st.note?.startsWith('Shortened') || st.note?.startsWith('Cut short')) v -= 0.3
  }
  mealStarts.sort((a, b) => a - b)
  for (let i = 1; i < mealStarts.length; i++) if (mealStarts[i] - mealStarts[i - 1] < 240) v -= 0.6
  v -= 0.0017 * s.totalDriveMin
  v -= 0.003 * s.waitMin
  if (s.returnMin > 1230) v -= ((s.returnMin - 1230) / 30) * 0.25
  if (s.departMin < 420) v -= ((420 - s.departMin) / 60) * 0.15
  const activity = s.stops.reduce((a, st) => a + (st.endMin - st.startMin), 0)
  if (activity < s.totalDriveMin * 0.8) v -= 0.3
  return v
}

/** Best feasible order and departure for a set of stops, or null. */
export function bestSchedule(places: Place[], ctx: PlanContext, anchorId: string, fixedOrder = false): { sched: Schedule; value: number } | null {
  const orders = fixedOrder ? [places] : permutations(places)
  const req = ctx.req.departMin
  const departs = [req, req - 60, req - 120, req + 60, req + 120, req + 180].filter((d) => d >= 360 && d <= 780)
  let best: { sched: Schedule; value: number } | null = null
  for (const depart of departs) {
    // Shifting away from the requested departure costs a little.
    const shift = depart < req ? ((req - depart) / 60) * 0.12 : ((depart - req) / 60) * 0.08
    for (const order of orders) {
      const sched = schedule(order, depart, ctx.daylight)
      if (!sched.feasible) continue
      const value = evaluate(sched, ctx, anchorId) - shift
      if (!best || value > best.value) best = { sched, value }
    }
  }
  return best
}

function combos(anchor: Place, ctx: PlanContext): Place[][] {
  const near = [...ctx.scores.values()]
    .filter((s) => s.place.id !== anchor.id && legMinutes(anchor, s.place) <= 45)
    .sort((a, b) => b.score - a.score)
  const longHike = anchor.category === 'hike' && (anchor.hike?.miles ?? 0) >= 5
  const foods = near.filter((s) => FOOD.includes(s.place.category)).slice(0, 4).map((s) => s.place)
  const sights = near
    .filter((s) => !FOOD.includes(s.place.category))
    .filter((s) => !(longHike && s.place.category === 'hike'))
    .filter((s) => !(anchor.category === 'hike' && s.place.category === 'hike' && (s.place.hike?.miles ?? 0) >= 4))
    .slice(0, 3)
    .map((s) => s.place)
  const [f1, f2, f3] = foods
  const [s1, s2] = sights
  const raw: (Place | undefined)[][] = [
    [anchor],
    [anchor, f1],
    [anchor, f2],
    [anchor, f3],
    [anchor, s1],
    [anchor, f1, s1],
    [anchor, f2, s1],
    [anchor, f1, s2],
    [anchor, f1, f2],
    [anchor, f1, s1, f2],
    [anchor, f1, s1, s2],
  ]
  const seen = new Set<string>()
  const out: Place[][] = []
  for (const c of raw) {
    if (c.some((x) => !x)) continue
    const set = c as Place[]
    if (validSet(set)) continue
    const key = set.map((p) => p.id).sort().join('|')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(set)
  }
  return out
}

const VERB: Record<Category, string> = {
  hike: 'Hike',
  scenic: 'See',
  coast: 'Walk',
  town: 'Explore',
  museum: 'Visit',
  historic: 'Tour',
  farm: 'Stop at',
  maple: 'Have maple treats at',
  cheese: 'Taste cheese at',
  seafood: 'Eat at',
  restaurant: 'Eat at',
  brewery: 'Have a drink at',
  winter: 'Ski or snowshoe at',
  event: 'Go to',
}

export function describeStops(places: Place[]): string {
  const parts = places.map((p, i) => {
    const v = VERB[p.category]
    return `${i === 0 ? v : v.toLowerCase()} ${p.name}`
  })
  if (parts.length === 1) return parts[0] + '.'
  return parts.slice(0, -1).join(', ') + ', then ' + parts[parts.length - 1] + '.'
}

/** Turn a schedule into an itinerary with reasons, warnings and tips. */
export function toItinerary(sched: Schedule, ctx: PlanContext, value: number, source: 'rules' | 'ai', extra?: { title?: string; summary?: string; reasons?: string[]; tips?: string[] }): Itinerary {
  const places = sched.stops.map((s) => s.place ?? PLACE_BY_ID[s.placeId])
  const score = (p: Place) => getScore(ctx, p.id)?.score ?? 0
  const sights = places.filter((p) => !FOOD.includes(p.category))
  const anchor = (sights.length ? sights : places).reduce((a, b) => (score(b) > score(a) ? b : a))
  const regionIds = [...new Set(places.map((p) => p.region))]
  const reasons: string[] = []
  const warnings: string[] = []
  for (const p of places) {
    const sc = getScore(ctx, p.id)
    sc?.reasons.forEach((r) => reasons.push(r.includes('weather') || r.includes('wet') ? `${r} (${p.name})` : r))
    sc?.warnings.forEach((w) => warnings.push(`${p.name}: ${w}`))
    if (ctx.history.visitedPlaces.has(p.id)) warnings.push(`You've been to ${p.name} before.`)
  }
  for (const r of regionIds) {
    if (!ctx.history.regionVisits[r] && r !== HOME_REGION) reasons.push(`A new region for you: ${REGION_BY_ID[r].name}`)
  }
  const tips: string[] = []
  const hasMeal = places.some(isMeal)
  const spansLunch = sched.stops.some((s) => s.startMin <= 720 && s.endMin >= 780)
  if (!hasMeal && spansLunch) tips.push('No lunch stop is planned. Pack a lunch or grab one on the way.')
  if (places.some((p) => p.category === 'hike')) {
    tips.push(`Sunset is at ${fmtTime(ctx.daylight.sunset)}. Carry a headlamp anyway.`)
  }
  if (sched.departMin < ctx.req.departMin) tips.push(`It leaves earlier than you asked (${fmtTime(sched.departMin)}) to fit the day into daylight.`)
  if (sched.departMin > ctx.req.departMin) tips.push(`No need to rush: leaving at ${fmtTime(sched.departMin)} lines up with opening hours.`)
  if (sched.returnMin > 21 * 60) tips.push(`A late return: you'd get home around ${fmtTime(sched.returnMin)}.`)

  const region = REGION_BY_ID[anchor.region]
  return {
    id: `${source}-${places.map((p) => p.id).join('-')}`,
    source,
    title: extra?.title ?? `${region.name}: ${anchor.name}`,
    summary: extra?.summary ?? describeStops(places),
    regionIds,
    departMin: sched.departMin,
    returnMin: sched.returnMin,
    homeLegMin: sched.homeLegMin,
    totalDriveMin: sched.totalDriveMin,
    stops: sched.stops,
    reasons: [...new Set([...(extra?.reasons ?? []), ...reasons])].slice(0, 6),
    warnings: [...new Set(warnings)],
    tips: [...new Set([...(extra?.tips ?? []), ...tips])],
    score: value,
  }
}

const GROUP: Record<Category, string> = {
  hike: 'outdoor', scenic: 'outdoor', coast: 'outdoor', winter: 'outdoor',
  town: 'culture', museum: 'culture', historic: 'culture', event: 'event',
  farm: 'food', maple: 'food', cheese: 'food', seafood: 'food', restaurant: 'food', brewery: 'food',
}

/** Up to `n` itineraries from the rules, each centered on a different region. */
export function planWithRules(ctx: PlanContext, n = 3, exclude: Itinerary[] = []): Itinerary[] {
  const dest = ctx.destinations
  const all = [...ctx.scores.values()].sort((a, b) => b.score - a.score)
  const destAnchors = dest
    ? all.filter((s) => dest.placeIds.has(s.place.id) || (dest.regionIds.has(s.place.region) && !FOOD.includes(s.place.category))).slice(0, 15)
    : []
  // Destination mode only when at least one destination can actually be visited that day.
  const focused = destAnchors.length > 0
  const anchors = focused ? destAnchors : all.filter((s) => ctx.req.focus === 'food' || !FOOD.includes(s.place.category)).slice(0, 30)

  const candidates: { places: Place[]; sched: Schedule; value: number; anchor: Place }[] = []
  for (const a of anchors) {
    const options: { places: Place[]; sched: Schedule; value: number }[] = []
    for (const set of combos(a.place, ctx)) {
      const r = bestSchedule(set, ctx, a.place.id)
      if (r) options.push({ places: set, ...r })
    }
    options.sort((x, y) => y.value - x.value)
    // Around a destination, keep several variations; otherwise just the best day per anchor.
    for (const o of options.slice(0, focused ? 4 : 1)) candidates.push({ ...o, anchor: a.place })
  }
  candidates.sort((a, b) => b.value - a.value)

  const chosen: typeof candidates = []
  const usedRegions = new Set(exclude.flatMap((i) => i.regionIds.slice(0, 1)))
  const usedPlaces = new Set(exclude.flatMap((i) => i.stops.map((s) => s.placeId)))
  const usedSets = new Set(exclude.map((i) => i.stops.map((s) => s.placeId).sort().join('|')))
  const usedGroups: string[] = []
  const isDest = (p: Place) => !!dest && (dest.placeIds.has(p.id) || dest.regionIds.has(p.region))
  const pick = (strict: boolean) => {
    for (const c of candidates) {
      if (chosen.length + exclude.length >= n) return
      if (chosen.includes(c)) continue
      const key = c.places.map((p) => p.id).sort().join('|')
      if (usedSets.has(key)) continue
      if (focused) {
        // Options may share a destination, but should otherwise be different days: first try for
        // a different main stop and at most one stop in common with the options already chosen.
        if (strict) {
          if (chosen.some((x) => x.anchor.id === c.anchor.id)) continue
          const shared = c.places.filter((p) => usedPlaces.has(p.id)).length
          const sharedNonDest = c.places.filter((p) => !isDest(p) && usedPlaces.has(p.id)).length
          if (shared > 1 || sharedNonDest > 0) continue
        }
      } else {
        if (usedRegions.has(c.anchor.region)) continue
        if (c.places.some((p) => usedPlaces.has(p.id))) continue
        const g = GROUP[c.anchor.category]
        if (strict && usedGroups.filter((x) => x === g).length >= 2) continue
        usedGroups.push(g)
      }
      chosen.push(c)
      usedSets.add(key)
      usedRegions.add(c.anchor.region)
      c.places.forEach((p) => usedPlaces.add(p.id))
    }
  }
  pick(true)
  pick(false)
  const out = chosen.map((c) => toItinerary(c.sched, ctx, c.value, 'rules'))
  // Options built around the same place get the same title; tell them apart by another stop.
  out.forEach((it, i) => {
    if (!out.some((o, j) => j !== i && o.title === it.title)) return
    const other = it.stops.map((s) => s.place ?? PLACE_BY_ID[s.placeId]).find((p) => !it.title.includes(p.name))
    if (other) it.title = `${it.title} + ${other.name}`
  })
  return out
}

/** Build an itinerary from an ordered list of place ids. */
export function itineraryFromIds(ids: string[], ctx: PlanContext, extra: Parameters<typeof toItinerary>[4]): { itinerary: Itinerary | null; problem?: string } {
  return itineraryFromPlaces(ids.map((id) => PLACE_BY_ID[id]).filter(Boolean), ctx, extra)
}

/**
 * Build and check an itinerary from places in visiting order. Curated places must be open and in
 * reach that day; off-list places (source 'claude') go through checkFoundPlace. Every plan, whoever
 * proposed it, must pass the same schedule rules.
 */
export function itineraryFromPlaces(places: Place[], ctx: PlanContext, extra: Parameters<typeof toItinerary>[4]): { itinerary: Itinerary | null; problem?: string } {
  if (places.length === 0) return { itinerary: null, problem: 'No stops' }
  for (const p of places) {
    if (p.source === 'claude') {
      const problem = checkFoundPlace(p, ctx)
      if (problem) return { itinerary: null, problem }
      ctx.extraScores.set(p.id, scorePlace(p, ctx.req.date, ctx.req.focus, ctx.forecast, ctx.history))
    } else if (!ctx.scores.has(p.id)) {
      return { itinerary: null, problem: `${p.name} isn't open or is too far away that day` }
    }
  }
  const invalid = validSet(places)
  if (invalid) return { itinerary: null, problem: invalid }
  const anchorId = places[0].id
  const r = bestSchedule(places, ctx, anchorId, true) ?? bestSchedule(places, ctx, anchorId)
  if (!r) {
    const s = schedule(places, ctx.req.departMin, ctx.daylight)
    return { itinerary: null, problem: s.problems.join('; ') }
  }
  return { itinerary: toItinerary(r.sched, ctx, r.value, 'ai', extra) }
}
