import type { Focus, Itinerary } from './plan-types'
import { normalizeItinerary } from './storage'

/*
 * Generated plans are saved so they can be reopened without paying for another AI run.
 * Same compatibility rules as trips (see storage.ts): additive changes only, and everything
 * passes through normalizePlanSet() on load.
 */

export interface PlanInput {
  date: string // ISO
  depart: string // "HH:MM"
  focus: Focus
  /** Places, towns or areas to build the day around. */
  destinations: string[]
}

export interface Notice {
  text: string
  error?: boolean
}

export interface PlanSet {
  id: string
  createdAt: string // ISO timestamp
  input: PlanInput
  itineraries: Itinerary[]
  notices: Notice[]
  /** Model name if Claude planned it, otherwise null. */
  model: string | null
  searches: number
}

const KEY = 'dtp.plans.v1' // permanent
export const MAX_SAVED_PLANS = 30
const FOCI: Focus[] = ['any', 'outdoors', 'food', 'towns', 'events']

export function parseDestinations(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,;]+/)
        .map((s) => s.trim().replace(/\s+/g, ' '))
        .filter((s) => s.length >= 2),
    ),
  ].slice(0, 6)
}

/** Two requests are the same if they would produce the same plan. */
export function inputKey(i: PlanInput): string {
  const dests = i.destinations.map((d) => d.toLowerCase()).sort().join('|')
  return `${i.date}|${i.depart}|${i.focus}|${dests}`
}

export function normalizePlanSet(raw: unknown): PlanSet | null {
  const p = raw as Partial<PlanSet> | null
  if (!p || typeof p !== 'object' || !p.input || typeof p.input.date !== 'string') return null
  const itineraries = (Array.isArray(p.itineraries) ? p.itineraries : []).map(normalizeItinerary).filter((i): i is Itinerary => !!i)
  return {
    id: typeof p.id === 'string' ? p.id : `${p.input.date}-${Date.now()}`,
    createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
    input: {
      date: p.input.date,
      depart: typeof p.input.depart === 'string' ? p.input.depart : '08:00',
      focus: FOCI.includes(p.input.focus as Focus) ? (p.input.focus as Focus) : 'any',
      destinations: Array.isArray(p.input.destinations) ? p.input.destinations.filter((d) => typeof d === 'string') : [],
    },
    itineraries,
    notices: (Array.isArray(p.notices) ? p.notices : []).filter((n) => n && typeof n.text === 'string'),
    model: typeof p.model === 'string' ? p.model : null,
    searches: typeof p.searches === 'number' ? p.searches : 0,
  }
}

export function normalizePlanSets(raw: unknown): PlanSet[] {
  return (Array.isArray(raw) ? raw : [])
    .map(normalizePlanSet)
    .filter((p): p is PlanSet => !!p)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_SAVED_PLANS)
}

/** Newest first, capped. Re-adding an id replaces it. */
export function addPlanSet(list: PlanSet[], set: PlanSet): PlanSet[] {
  return [set, ...list.filter((p) => p.id !== set.id)].slice(0, MAX_SAVED_PLANS)
}

export function loadPlanSets(): PlanSet[] {
  try {
    return normalizePlanSets(JSON.parse(localStorage.getItem(KEY) ?? '[]'))
  } catch {
    return []
  }
}

export function savePlanSets(list: PlanSet[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    // Storage full: keep the newest half rather than losing everything.
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, Math.ceil(list.length / 2))))
  }
}
