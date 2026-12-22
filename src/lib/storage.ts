import { PLACE_BY_ID, resolvePlaceId } from '../data/places'
import { REGION_BY_ID, resolveRegionId } from '../data/regions'
import type { Place } from '../data/types'
import type { Itinerary } from './plan-types'

/*
 * Compatibility rules for saved data (trips live only in the user's browser, so there is no
 * server-side migration to fall back on):
 *  - Only ever ADD fields, and make them optional. Never rename or repurpose a stored field.
 *  - Every trip passes through normalizeTrip() on load and import, which fills defaults and
 *    maps retired ids. It must accept data from every earlier schema version.
 *  - Curated place and region ids are locked (see src/data/id-lock.test.ts). Retire an id by
 *    adding it to the alias map in places/index.ts or regions.ts, never by deleting it.
 *  - The localStorage keys below never change.
 *
 * Schema history:
 *  1 (Nov 2026): first release.
 *  2: trips gain `foundPlaces` (places Claude found on the web, stored as full snapshots), and
 *     saved itinerary stops gain a `place` snapshot.
 */
export const SCHEMA_VERSION = 2

export interface Settings {
  apiKey: string
  model: string
  useAI: boolean
  departTime: string // "HH:MM"
  maxOneWayOverride: number | null // minutes
}

export interface CustomPlace {
  name: string
  regionId: string
}

export interface Trip {
  id: string
  date: string // ISO
  title: string
  /** Curated place ids. */
  placeIds: string[]
  /** Places typed in by hand (no coordinates). */
  customPlaces: CustomPlace[]
  /** Places Claude found on the web, saved in full so they never depend on the curated list. Schema 2+. */
  foundPlaces: Place[]
  /** Regions covered, derived from the places plus any picked by hand. */
  regionIds: string[]
  notes: string
  rating: number | null // 1-5
  source: 'app' | 'manual'
  itinerary?: Itinerary
}

export const MODELS = [
  { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6 (balanced)' },
  { id: 'claude-opus-5-6', label: 'Claude Opus 5.6 (most thorough; about twice the cost)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest and cheapest)' },
]

/** Models no longer offered. Saved settings move to the successor; saved plans keep the name of the model that made them. */
const RETIRED_MODELS: Record<string, { name: string; successor: string }> = {
  'claude-sonnet-5-5': { name: 'Claude Sonnet 5.5', successor: 'claude-sonnet-5-6' },
  'claude-opus-5-5': { name: 'Claude Opus 5.5', successor: 'claude-opus-5-6' },
}

export const modelName = (id: string): string => MODELS.find((m) => m.id === id)?.label.split(' (')[0] ?? RETIRED_MODELS[id]?.name ?? id

/** Move saved settings off a retired model. */
export function upgradeModel<T extends Partial<Settings>>(s: T): T {
  const successor = s.model && RETIRED_MODELS[s.model]?.successor
  return successor ? { ...s, model: successor } : s
}

export const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  model: 'claude-sonnet-5-6',
  useAI: true,
  departTime: '08:00',
  maxOneWayOverride: null,
}

// Storage keys are permanent. Do not rename them.
const SETTINGS_KEY = 'dtp.settings.v1'
const TRIPS_KEY = 'dtp.trips.v1'
const SCHEMA_KEY = 'dtp.schema'

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback)
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

function normalizeFoundPlace(raw: unknown): Place | null {
  const p = raw as Partial<Place> | null
  if (!p || typeof p.name !== 'string' || typeof p.lat !== 'number' || typeof p.lon !== 'number') return null
  return {
    id: str(p.id, `found:${p.name}`),
    name: p.name,
    state: (p.state ?? 'NH') as Place['state'],
    region: resolveRegionId(str(p.region)) ?? 'upper-valley',
    lat: p.lat,
    lon: p.lon,
    driveMin: typeof p.driveMin === 'number' ? p.driveMin : 60,
    category: p.category ?? 'town',
    tags: arr<string>(p.tags),
    setting: p.setting ?? 'mixed',
    durationMin: typeof p.durationMin === 'number' ? p.durationMin : 60,
    description: str(p.description),
    ...(p.open ? { open: p.open } : {}),
    ...(p.close ? { close: p.close } : {}),
    ...(p.hike ? { hike: p.hike } : {}),
    ...(p.url ? { url: p.url } : {}),
    ...(p.verified ? { verified: p.verified } : {}),
    source: 'claude',
  }
}

export function normalizeItinerary(raw: unknown): Itinerary | undefined {
  const it = raw as Partial<Itinerary> | null
  if (!it || !Array.isArray(it.stops)) return undefined
  const stops = it.stops
    .map((s) => {
      const id = resolvePlaceId(s.placeId) ?? s.placeId
      const place = s.place ?? PLACE_BY_ID[id]
      return place ? { ...s, placeId: id, place } : null
    })
    .filter((s): s is NonNullable<typeof s> => s !== null)
  if (stops.length === 0) return undefined
  return {
    id: str(it.id),
    source: it.source === 'ai' ? 'ai' : 'rules',
    title: str(it.title),
    summary: str(it.summary),
    regionIds: arr<string>(it.regionIds).map((r) => resolveRegionId(r) ?? r),
    departMin: it.departMin ?? 480,
    returnMin: it.returnMin ?? 1080,
    homeLegMin: it.homeLegMin ?? 0,
    totalDriveMin: it.totalDriveMin ?? 0,
    stops,
    reasons: arr<string>(it.reasons),
    warnings: arr<string>(it.warnings),
    tips: arr<string>(it.tips),
    score: it.score ?? 0,
  }
}

/** Bring a trip from any schema version up to the current one. Never throws; drops only unusable bits. */
export function normalizeTrip(raw: unknown): Trip | null {
  const t = raw as Partial<Trip> | null
  if (!t || typeof t !== 'object') return null
  const placeIds = arr<string>(t.placeIds)
    .map((id) => resolvePlaceId(id))
    .filter((id): id is string => !!id)
  const customPlaces = arr<CustomPlace>(t.customPlaces)
    .filter((c) => c && typeof c.name === 'string')
    .map((c) => ({ name: c.name, regionId: resolveRegionId(c.regionId) ?? 'upper-valley' }))
  const foundPlaces = arr<unknown>(t.foundPlaces)
    .map(normalizeFoundPlace)
    .filter((p): p is Place => !!p)
  const derived = [...placeIds.map((id) => PLACE_BY_ID[id].region), ...customPlaces.map((c) => c.regionId), ...foundPlaces.map((p) => p.region)]
  const regionIds = [
    ...new Set([...arr<string>(t.regionIds).map((r) => resolveRegionId(r)).filter((r): r is string => !!r && !!REGION_BY_ID[r]), ...derived]),
  ]
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str(t.date)) ? (t.date as string) : new Date().toISOString().slice(0, 10)
  return {
    id: str(t.id) || newId(),
    date,
    title: str(t.title) || 'Day trip',
    placeIds,
    customPlaces,
    foundPlaces,
    regionIds,
    notes: str(t.notes),
    rating: typeof t.rating === 'number' && t.rating >= 1 && t.rating <= 5 ? t.rating : null,
    source: t.source === 'app' ? 'app' : 'manual',
    itinerary: normalizeItinerary(t.itinerary),
  }
}

export function normalizeTrips(raw: unknown): Trip[] {
  return arr<unknown>(raw)
    .map(normalizeTrip)
    .filter((t): t is Trip => !!t)
}

export function loadSettings(): Settings {
  try {
    return upgradeModel({ ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') })
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
}

export function loadTrips(): Trip[] {
  let raw: unknown = []
  try {
    raw = JSON.parse(localStorage.getItem(TRIPS_KEY) ?? '[]')
  } catch {
    // Keep the unreadable original so it can be recovered by hand; don't overwrite it.
    const bad = localStorage.getItem(TRIPS_KEY)
    if (bad) localStorage.setItem(`${TRIPS_KEY}.unreadable.${Date.now()}`, bad)
    return []
  }
  const stored = Number(localStorage.getItem(SCHEMA_KEY) ?? '1')
  if (stored < SCHEMA_VERSION && Array.isArray(raw) && raw.length > 0) {
    // One-time safety copy of the pre-upgrade data.
    localStorage.setItem(`${TRIPS_KEY}.backup.schema${stored}`, JSON.stringify(raw))
  }
  return normalizeTrips(raw)
}

export function saveTrips(trips: Trip[]) {
  localStorage.setItem(TRIPS_KEY, JSON.stringify(trips))
  localStorage.setItem(SCHEMA_KEY, String(SCHEMA_VERSION))
}

/** Backup file. The API key is never included. */
export function exportData(trips: Trip[], settings: Settings, plans: unknown[] = []): string {
  const { apiKey: _omit, ...safe } = settings
  void _omit
  return JSON.stringify({ app: 'day-trip-planner', version: SCHEMA_VERSION, exportedAt: new Date().toISOString(), trips, settings: safe, plans }, null, 2)
}

/** Accepts backups from any schema version. `plans` is raw (normalize with normalizePlanSets); older backups have none. */
export function parseImport(text: string): { trips: Trip[]; settings?: Partial<Settings>; plans: unknown[] } {
  const data = JSON.parse(text)
  if (!data || data.app !== 'day-trip-planner' || !Array.isArray(data.trips)) {
    throw new Error("This doesn't look like a Day Trip Planner backup file.")
  }
  if (typeof data.version === 'number' && data.version > SCHEMA_VERSION) {
    throw new Error('This backup is from a newer version of the app. Reload the page to update, then try again.')
  }
  return { trips: normalizeTrips(data.trips), settings: data.settings ? upgradeModel(data.settings) : undefined, plans: Array.isArray(data.plans) ? data.plans : [] }
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}

/** All places on a trip that have coordinates (curated plus found). */
export function tripPlaces(t: Trip): Place[] {
  return [...t.placeIds.map((id) => PLACE_BY_ID[id]).filter(Boolean), ...t.foundPlaces]
}
