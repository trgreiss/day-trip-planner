import type Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it } from 'vitest'
import { PLACES, PLACE_BY_ID } from '../data/places'
import { REGIONS } from '../data/regions'
import { planWithClaude, type Progress, stopToPlace } from './claude'
import { buildContext, checkFoundPlace, homeDriveEstimate, itineraryFromPlaces } from './planner'
import { buildHistory } from './scoring'
import { normalizeTrip } from './storage'
import type { Forecast } from './weather'

// ---- fixtures -------------------------------------------------------------------------------

const DATE = '2026-12-12' // a Saturday in December: about 9 hours of daylight, 2-hour reach

function forecast(): Forecast {
  const f: Forecast = {}
  for (const r of REGIONS) f[r.id] = { [DATE]: { code: 2, hi: 30, lo: 15, precipProb: 10, precipIn: 0, snowIn: 0, gustMph: 15, source: 'forecast' } }
  return f
}
const ctxFor = () => buildContext({ date: DATE, departMin: 480, focus: 'any' }, forecast(), buildHistory([]), null)

type Stop = Parameters<typeof stopToPlace>[0]
function found(over: Partial<Stop>): Stop {
  return {
    curated_id: null, name: 'Somewhere', town: 'Woodstock', state: 'VT', lat: 43.624, lon: -72.515, region_id: 'woodstock',
    category: 'restaurant', setting: 'indoor', meal: 'lunch', drive_minutes_from_lebanon: 25, open: '11:30', close: '21:00',
    duration_minutes: 75, hike: null, description: 'A good lunch.', verified: 'Hours on the website for Dec 12', source_url: 'https://example.com/a',
    ...over,
  }
}
function curated(id: string): Stop {
  const p = PLACE_BY_ID[id]
  return found({ curated_id: id, name: p.name, lat: p.lat, lon: p.lon, region_id: p.region, category: p.category, setting: p.setting })
}
const itin = (title: string, stops: Stop[]) => ({ title, summary: `${title} summary`, reasons: ['Because'], tips: [], stops })

const GOOD = [
  itin('Wassail weekend in Woodstock', [curated('woodstock-wassail'), found({ name: 'Village Lunch Spot', open: '11:00', close: '20:00' })]),
  itin('Littleton for the holidays', [curated('littleton'), found({ name: 'Main Street Brewpub', town: 'Littleton', state: 'NH', lat: 44.306, lon: -71.771, region_id: 'north-country', category: 'brewery', meal: 'lunch', open: '12:00', close: '20:00' })]),
  itin('Montpelier and maple', [curated('montpelier'), curated('morse-farm')]),
]
// Portland, ME is beyond December's 2-hour reach.
const TOO_FAR = itin('Portland lights', [found({ name: 'Old Port Holiday Market', town: 'Portland', state: 'ME', lat: 43.656, lon: -70.254, region_id: 'portland', category: 'event', setting: 'outdoor', meal: 'none', drive_minutes_from_lebanon: 100, open: '10:00', close: '18:00' })])
const KEENE = itin('Keene day', [found({ name: 'Keene Gallery', town: 'Keene', state: 'NH', lat: 42.934, lon: -72.278, region_id: 'monadnock', category: 'museum', setting: 'indoor', meal: 'none', open: '10:00', close: '17:00', duration_minutes: 90 })])

// ---- a stand-in Anthropic client that replays scripted turns --------------------------------

type Block = Record<string, unknown>
interface Turn { stop_reason: string; content: Block[] }
const search = (q: string, id = q): Block[] => [
  { type: 'server_tool_use', id: `srv_${id}`, name: 'web_search', input: { query: q } },
  { type: 'web_search_tool_result', tool_use_id: `srv_${id}`, content: [] },
]
const submit = (itineraries: unknown[], id = 'tu_1'): Block => ({ type: 'tool_use', id, name: 'submit_plan', input: { itineraries } })

function fakeClient(turns: Turn[]) {
  const requests: { messages: { role: string; content: unknown }[]; tools: { name: string; type?: string }[] }[] = []
  const client = {
    beta: {
      messages: {
        stream(params: (typeof requests)[number]) {
          requests.push(JSON.parse(JSON.stringify(params)))
          const turn = turns.shift()
          if (!turn) throw new Error('Unexpected extra request')
          const handlers: ((b: Block) => void)[] = []
          return {
            on(event: string, cb: (b: Block) => void) {
              if (event === 'contentBlock') handlers.push(cb)
              return this
            },
            async finalMessage() {
              turn.content.forEach((b) => handlers.forEach((h) => h(b)))
              return { ...turn, role: 'assistant', type: 'message' }
            },
          }
        },
      },
    },
  }
  return { client: client as unknown as Anthropic, requests }
}

async function run(turns: Turn[]) {
  const { client, requests } = fakeClient(turns)
  const progress: Progress[] = []
  const result = await planWithClaude(ctxFor(), [], 'test-key', 'claude-sonnet-5-6', (p) => progress.push(p), client)
  return { result, requests, progress }
}

// ---- tests ----------------------------------------------------------------------------------

describe('stops from Claude', () => {
  it('uses the curated entry when Claude names a curated id', () => {
    expect(stopToPlace(curated('montpelier'))).toBe(PLACE_BY_ID['montpelier'])
  })

  it('turns an off-list stop into a found place with a stable id', () => {
    const p = stopToPlace(found({ name: "Polly's Café & Bar", town: 'Sugar Hill', open: '7:30', source_url: 'not a url' }))
    expect(p.id).toBe('found:polly-s-cafe-bar-sugar-hill')
    expect(p.source).toBe('claude')
    expect(p.tags).toContain('lunch')
    expect(p.open).toBeUndefined() // "7:30" isn't HH:MM, so it's dropped rather than trusted
    expect(p.url).toBeUndefined()
    expect(p.verified).toContain('Dec 12')
  })
})

describe('checking found places', () => {
  it('estimates drive times close to the curated ones', () => {
    const errors = PLACES.map((p) => Math.abs(homeDriveEstimate(p.lat, p.lon) - p.driveMin) / p.driveMin).sort((a, b) => a - b)
    expect(errors[Math.floor(errors.length / 2)]).toBeLessThan(0.2) // median error under 20%
  })

  it("doesn't trust an optimistic drive time from Claude", () => {
    const p = stopToPlace(TOO_FAR.stops[0])
    expect(checkFoundPlace(p, ctxFor())).toMatch(/beyond today's 120-minute reach/)
    expect(p.driveMin).toBeGreaterThan(130)
  })

  it('rejects coordinates outside New England', () => {
    const p = stopToPlace(found({ name: 'Wrong Place', lat: 40.7, lon: -74.0 }))
    expect(checkFoundPlace(p, ctxFor())).toMatch(/outside New England/)
  })

  it('applies the daylight rule to found hikes', () => {
    const ctx = ctxFor()
    const hike = stopToPlace(found({ name: 'Long Ridge Trail', category: 'hike', setting: 'outdoor', meal: 'none', open: null, close: null, duration_minutes: 540, hike: { miles: 12, gain_ft: 3600, summit_ft: 3900, difficulty: 'strenuous', above_treeline: false } }))
    const r = itineraryFromPlaces([hike], ctx, {})
    expect(r.itinerary).toBeNull()
    expect(r.problem).toMatch(/dark/)
  })

  it('accepts a mixed curated and found day, with place snapshots on every stop', () => {
    const r = itineraryFromPlaces(GOOD[0].stops.map(stopToPlace), ctxFor(), { title: 'x' })
    expect(r.problem).toBeUndefined()
    expect(r.itinerary!.stops.every((s) => s.place)).toBe(true)
    expect(r.itinerary!.stops.some((s) => s.place!.source === 'claude')).toBe(true)
  })

  it('a saved trip with found places survives a save and reload', () => {
    const r = itineraryFromPlaces(GOOD[1].stops.map(stopToPlace), ctxFor(), {})
    const places = r.itinerary!.stops.map((s) => s.place!)
    const trip = { id: 't', date: DATE, title: 'x', placeIds: places.filter((p) => p.source !== 'claude').map((p) => p.id), customPlaces: [], foundPlaces: places.filter((p) => p.source === 'claude'), regionIds: r.itinerary!.regionIds, notes: '', rating: null, source: 'app' as const, itinerary: r.itinerary! }
    const back = normalizeTrip(JSON.parse(JSON.stringify(trip)))!
    expect(back.foundPlaces[0].name).toBe('Main Street Brewpub')
    expect(back.itinerary!.stops).toHaveLength(2)
    expect(buildHistory([back]).visitedPlaces.has(places.find((p) => p.source === 'claude')!.id)).toBe(true)
  })
})

describe('the Claude planning loop', () => {
  it('sends web search and submit_plan tools, reports searches, and accepts 3 good plans', async () => {
    const { result, requests, progress } = await run([{ stop_reason: 'tool_use', content: [...search('Woodstock Wassail 2026 schedule'), ...search('Littleton NH holiday events December 12'), submit(GOOD)] }])
    expect(requests[0].tools.map((t) => t.name)).toEqual(['web_search', 'submit_plan'])
    expect(result.itineraries.map((i) => i.title)).toEqual(GOOD.map((g) => g.title))
    expect(result.itineraries.every((i) => i.source === 'ai')).toBe(true)
    expect(result.searches).toBe(2)
    expect(progress.filter((p) => p.kind === 'search')).toHaveLength(2)
    expect(result.rejected).toEqual([])
  })

  it('continues after pause_turn, resending the paused turn unchanged', async () => {
    const paused = { stop_reason: 'pause_turn', content: search('Montpelier holiday hours') }
    const { result, requests } = await run([paused, { stop_reason: 'tool_use', content: [submit(GOOD)] }])
    expect(requests).toHaveLength(2)
    expect(requests[1].messages.at(-1)).toEqual({ role: 'assistant', content: paused.content })
    expect(result.itineraries).toHaveLength(3)
  })

  it('sends rule violations back and accepts the fix', async () => {
    const { result, requests } = await run([
      { stop_reason: 'tool_use', content: [submit([GOOD[0], GOOD[1], TOO_FAR], 'tu_1')] },
      { stop_reason: 'tool_use', content: [submit([GOOD[0], GOOD[1], GOOD[2]], 'tu_2')] },
    ])
    const feedback = requests[1].messages.at(-1) as { content: { type: string; tool_use_id: string; content: string }[] }
    expect(feedback.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_1' })
    expect(feedback.content[0].content).toMatch(/Portland lights.*beyond today's 120-minute reach/)
    expect(feedback.content[0].content).toMatch(/2 itineraries passed/)
    expect(result.itineraries.map((i) => i.title)).toEqual(GOOD.map((g) => g.title))
    expect(result.rejected).toEqual([])
  })

  it('stops after one repair and reports what still failed', async () => {
    const { result, requests } = await run([
      { stop_reason: 'tool_use', content: [submit([GOOD[0], TOO_FAR, TOO_FAR], 'tu_1')] },
      { stop_reason: 'tool_use', content: [submit([GOOD[0], KEENE, TOO_FAR], 'tu_2')] },
    ])
    expect(requests).toHaveLength(2)
    expect(result.itineraries.map((i) => i.title)).toEqual(['Wassail weekend in Woodstock', 'Keene day'])
    expect(result.rejected).toHaveLength(1)
    expect(result.rejected[0]).toMatch(/Portland lights/)
  })

  it('rejects a second plan in a region that is already used', async () => {
    const sameRegion = itin('Another Woodstock day', [curated('billings-farm')])
    const { result } = await run([
      { stop_reason: 'tool_use', content: [submit([GOOD[0], sameRegion, GOOD[2]], 'tu_1')] },
      { stop_reason: 'tool_use', content: [submit([GOOD[0], GOOD[1], GOOD[2]], 'tu_2')] },
    ])
    expect(result.itineraries).toHaveLength(3)
    expect(new Set(result.itineraries.map((i) => i.regionIds[0])).size).toBe(3)
  })

  it('nudges once if Claude answers in text instead of calling the tool', async () => {
    const { result, requests } = await run([
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Here are some ideas…' }] },
      { stop_reason: 'tool_use', content: [submit(GOOD)] },
    ])
    expect(requests[1].messages.at(-1)).toMatchObject({ role: 'user' })
    expect(result.itineraries).toHaveLength(3)
  })

  it('asks for a resubmission when the input does not match the schema', async () => {
    const { result, requests } = await run([
      { stop_reason: 'tool_use', content: [submit([{ title: 'broken' }], 'tu_1')] },
      { stop_reason: 'tool_use', content: [submit(GOOD, 'tu_2')] },
    ])
    expect((requests[1].messages.at(-1) as { content: { is_error: boolean }[] }).content[0].is_error).toBe(true)
    expect(result.itineraries).toHaveLength(3)
  })

  it('with named destinations, tells Claude about them and allows plans in the same region', async () => {
    const ctx = buildContext({ date: DATE, departMin: 480, focus: 'any', destinations: ['Woodstock', 'Narnia'] }, forecast(), buildHistory([]), null)
    const plans = [
      itin('Wassail day', [curated('woodstock-wassail'), found({ name: 'Village Lunch Spot', open: '11:00', close: '20:00' })]),
      itin('Woodstock farms', [curated('billings-farm'), curated('sugarbush-farm')]),
      itin('Woodstock and Quechee', [curated('woodstock-village'), curated('vins')]),
    ]
    const { client, requests } = fakeClient([{ stop_reason: 'tool_use', content: [submit(plans)] }])
    const result = await planWithClaude(ctx, [], 'k', 'claude-sonnet-5-6', () => {}, client)
    expect(result.itineraries).toHaveLength(3)
    expect(new Set(result.itineraries.map((i) => i.regionIds[0]))).toEqual(new Set(['woodstock']))
    const prompt = requests[0].messages[0].content as string
    expect(prompt).toContain('built around: "Woodstock", "Narnia"')
    expect(prompt).toContain('Not in the curated list (find them online): "Narnia"')
    expect(prompt).toContain('woodstock-village (Woodstock Village)')
    expect(prompt).toContain('extended to 180 minutes')
  })

  it('throws on a refusal so the app falls back to the rules', async () => {
    await expect(run([{ stop_reason: 'refusal', content: [] }])).rejects.toThrow(/declined/)
  })

  it('discards a submission that failed schema enforcement and asks again', async () => {
    const bad = { stop_reason: 'schema_enforcement_failed', content: [submit(GOOD.slice(0, 1), 'tu_bad')] }
    const { result, requests } = await run([bad, { stop_reason: 'tool_use', content: [submit(GOOD)] }])
    expect(result.itineraries).toHaveLength(3)
    expect(requests[1].messages).toEqual(requests[0].messages)
    await expect(run([bad, bad])).rejects.toThrow(/wrong format/)
  })
})
