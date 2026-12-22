import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, modelName, normalizeTrip, normalizeTrips, parseImport, SCHEMA_VERSION, upgradeModel } from './storage'

// Exactly what schema 1 (the first release) wrote to localStorage. Never edit these fixtures;
// add new ones when the schema changes.
const V1_MANUAL = {
  id: '6sa89pqomwzt08dh',
  date: '2026-11-27',
  title: 'Quechee Gorge',
  placeIds: ['quechee-gorge'],
  customPlaces: [{ name: 'Fort Foster Park', regionId: 'me-south-coast' }],
  regionIds: ['woodstock', 'me-south-coast'],
  notes: '',
  rating: null,
  source: 'manual',
}

const V1_FROM_APP = {
  id: 'abc123',
  date: '2026-11-28',
  title: 'Woodstock & Quechee: Mount Tom & Marsh-Billings-Rockefeller NHP',
  placeIds: ['mt-tom-woodstock', 'billings-farm', 'simon-pearce'],
  customPlaces: [],
  regionIds: ['woodstock'],
  notes: 'Lovely',
  rating: 5,
  source: 'app',
  itinerary: {
    id: 'rules-mt-tom-woodstock-billings-farm-simon-pearce',
    source: 'rules',
    title: 'Woodstock & Quechee: Mount Tom & Marsh-Billings-Rockefeller NHP',
    summary: 'Hike Mount Tom…',
    regionIds: ['woodstock'],
    departMin: 480,
    returnMin: 1015,
    homeLegMin: 15,
    totalDriveMin: 85,
    stops: [
      { placeId: 'mt-tom-woodstock', legMin: 25, arriveMin: 505, startMin: 505, endMin: 655 },
      { placeId: 'billings-farm', legMin: 0, arriveMin: 655, startMin: 655, endMin: 775 },
      { placeId: 'simon-pearce', legMin: 17, arriveMin: 792, startMin: 792, endMin: 882 },
    ],
    reasons: ['A new region for you: Woodstock & Quechee'],
    warnings: [],
    tips: [],
    score: 1.2,
  },
}

describe('saved trip compatibility', () => {
  it('loads schema 1 manual trips unchanged', () => {
    const t = normalizeTrip(V1_MANUAL)!
    expect(t).toMatchObject(V1_MANUAL)
    expect(t.foundPlaces).toEqual([])
  })

  it('loads schema 1 app trips and fills in itinerary place snapshots', () => {
    const t = normalizeTrip(V1_FROM_APP)!
    expect(t.placeIds).toEqual(V1_FROM_APP.placeIds)
    expect(t.rating).toBe(5)
    expect(t.itinerary?.stops).toHaveLength(3)
    expect(t.itinerary?.stops[0].place?.name).toContain('Mount Tom')
  })

  it('is idempotent', () => {
    const once = normalizeTrips([V1_MANUAL, V1_FROM_APP])
    const twice = normalizeTrips(JSON.parse(JSON.stringify(once)))
    expect(twice).toEqual(once)
  })

  it('survives damaged or partial records', () => {
    const trips = normalizeTrips([null, 42, { title: 'no fields' }, { ...V1_MANUAL, placeIds: ['no-such-place', 'quechee-gorge'], regionIds: 'oops' }])
    expect(trips).toHaveLength(2)
    expect(trips[0].title).toBe('no fields')
    expect(trips[1].placeIds).toEqual(['quechee-gorge'])
    expect(trips[1].regionIds).toContain('woodstock')
    expect(trips[1].regionIds).toContain('me-south-coast')
  })

  it('keeps found places from schema 2', () => {
    const found = { id: 'found:x', name: 'Sugar Shack X', state: 'VT', region: 'nek', lat: 44.5, lon: -72.1, driveMin: 80, category: 'maple', tags: [], setting: 'indoor', durationMin: 45, description: 'Pancakes', source: 'claude', url: 'https://example.com' }
    const t = normalizeTrip({ ...V1_MANUAL, foundPlaces: [found] })!
    expect(t.foundPlaces[0]).toMatchObject({ name: 'Sugar Shack X', region: 'nek', source: 'claude' })
    expect(t.regionIds).toContain('nek')
  })

  it('imports schema 1 backups and refuses ones from the future', () => {
    const v1 = JSON.stringify({ app: 'day-trip-planner', version: 1, trips: [V1_MANUAL], settings: { departTime: '07:30' } })
    expect(parseImport(v1).trips[0].title).toBe('Quechee Gorge')
    const future = JSON.stringify({ app: 'day-trip-planner', version: SCHEMA_VERSION + 1, trips: [] })
    expect(() => parseImport(future)).toThrow(/newer version/)
  })
})

describe('retired models', () => {
  it('moves saved settings to the successor and leaves current models alone', () => {
    expect(DEFAULT_SETTINGS.model).toBe('claude-sonnet-5-6')
    expect(upgradeModel({ model: 'claude-sonnet-5-5' }).model).toBe('claude-sonnet-5-6')
    expect(upgradeModel({ model: 'claude-opus-5-5' }).model).toBe('claude-opus-5-6')
    expect(upgradeModel({ model: 'claude-haiku-5-5' }).model).toBe('claude-haiku-5-5')
    const backup = JSON.stringify({ app: 'day-trip-planner', version: 2, trips: [], settings: { model: 'claude-opus-5-5' } })
    expect(parseImport(backup).settings?.model).toBe('claude-opus-5-6')
  })

  it('still names the model that made an older plan', () => {
    expect(modelName('claude-sonnet-5-5')).toBe('Claude Sonnet 5.5')
  })
})
