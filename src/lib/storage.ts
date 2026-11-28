import type { Itinerary } from './plan-types'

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
  placeIds: string[]
  customPlaces: CustomPlace[]
  /** Regions covered, derived from the places plus any picked by hand. */
  regionIds: string[]
  notes: string
  rating: number | null // 1-5
  source: 'app' | 'manual'
  itinerary?: Itinerary
}

export const MODELS = [
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (balanced; a few cents per plan)' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (most thoughtful; about twice the cost)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (fastest and cheapest)' },
]

export const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  model: 'claude-sonnet-5-5',
  useAI: true,
  departTime: '08:00',
  maxOneWayOverride: null,
}

const SETTINGS_KEY = 'dtp.settings.v1'
const TRIPS_KEY = 'dtp.trips.v1'

export function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
}

export function loadTrips(): Trip[] {
  try {
    const t = JSON.parse(localStorage.getItem(TRIPS_KEY) ?? '[]')
    return Array.isArray(t) ? t : []
  } catch {
    return []
  }
}

export function saveTrips(trips: Trip[]) {
  localStorage.setItem(TRIPS_KEY, JSON.stringify(trips))
}

/** Backup file. The API key is never included. */
export function exportData(trips: Trip[], settings: Settings): string {
  const { apiKey: _omit, ...safe } = settings
  void _omit
  return JSON.stringify({ app: 'day-trip-planner', version: 1, exportedAt: new Date().toISOString(), trips, settings: safe }, null, 2)
}

export function parseImport(text: string): { trips: Trip[]; settings?: Partial<Settings> } {
  const data = JSON.parse(text)
  if (!data || data.app !== 'day-trip-planner' || !Array.isArray(data.trips)) {
    throw new Error("This doesn't look like a Day Trip Planner backup file.")
  }
  return { trips: data.trips as Trip[], settings: data.settings }
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}
