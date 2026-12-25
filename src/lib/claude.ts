import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { PLACE_BY_ID, resolvePlaceId } from '../data/places'
import { REGIONS, REGION_BY_ID } from '../data/regions'
import type { Category, Place, StateCode } from '../data/types'
import type { Itinerary } from './plan-types'
import { holidayNote } from './holidays'
import { itineraryFromPlaces, type PlanContext, unavailableDestinations } from './planner'
import { hikeMinutes } from './scoring'
import { type Trip, tripPlaces } from './storage'
import { fmtDateLong, fmtTime } from './time'
import { weatherLine } from './weather'

const STATES: StateCode[] = ['NH', 'VT', 'ME', 'MA', 'CT', 'RI']
const CATEGORIES: Category[] = ['hike', 'scenic', 'coast', 'town', 'museum', 'historic', 'farm', 'maple', 'cheese', 'seafood', 'restaurant', 'brewery', 'winter', 'event']
const REGION_IDS = REGIONS.map((r) => r.id)
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

// ---- The submit_plan tool -------------------------------------------------------------------

const nullable = (type: string) => ({ type: [type, 'null'] })

const STOP_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['curated_id', 'name', 'town', 'state', 'lat', 'lon', 'region_id', 'category', 'setting', 'meal', 'drive_minutes_from_lebanon', 'open', 'close', 'duration_minutes', 'hike', 'description', 'verified', 'source_url'],
  properties: {
    curated_id: { ...nullable('string'), description: 'Id from the curated list if this stop is on it, otherwise null' },
    name: { type: 'string' },
    town: { type: 'string' },
    state: { type: 'string', enum: STATES },
    lat: { type: 'number', description: 'Latitude of the place itself (or its trailhead or parking area)' },
    lon: { type: 'number' },
    region_id: { type: 'string', enum: REGION_IDS, description: 'The closest region from the region list' },
    category: { type: 'string', enum: CATEGORIES },
    setting: { type: 'string', enum: ['outdoor', 'indoor', 'mixed'] },
    meal: { type: 'string', enum: ['none', 'breakfast', 'lunch', 'dinner'], description: 'Whether this stop is where they eat a meal' },
    drive_minutes_from_lebanon: { ...nullable('integer'), description: 'Your estimate of the one-way drive from Lebanon, NH' },
    open: { ...nullable('string'), description: 'Opening time on THIS date, "HH:MM" 24h, or null if always accessible' },
    close: { ...nullable('string'), description: 'Closing time on THIS date, "HH:MM" 24h, or null' },
    duration_minutes: { type: 'integer', description: 'Time to spend there (for hikes, the round-trip hiking time)' },
    hike: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          additionalProperties: false,
          required: ['miles', 'gain_ft', 'summit_ft', 'difficulty', 'above_treeline'],
          properties: {
            miles: { type: 'number', description: 'Round trip' },
            gain_ft: { type: 'integer' },
            summit_ft: nullable('integer'),
            difficulty: { type: 'string', enum: ['easy', 'moderate', 'strenuous'] },
            above_treeline: { type: 'boolean' },
          },
        },
      ],
    },
    description: { type: 'string', description: 'One or two sentences on what it is and why it is worth the stop' },
    verified: { type: 'string', description: 'What you confirmed online for this date (hours, event dates, seasonal status), or "not checked"' },
    source_url: { ...nullable('string'), description: 'The page you used to confirm it' },
  },
} as const

const SUBMIT_TOOL = {
  name: 'submit_plan',
  description: 'Submit exactly 3 day-trip itineraries. The app checks drive times, daylight and opening hours, and replies with any problems to fix.',
  strict: true,
  eager_input_streaming: true,
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['itineraries'],
    properties: {
      itineraries: {
        type: 'array',
        description: 'Exactly 3 itineraries',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'summary', 'reasons', 'tips', 'stops'],
          properties: {
            title: { type: 'string', description: 'Short and evocative, e.g. "Franconia Ridge & a Sugar Hill breakfast"' },
            summary: { type: 'string', description: 'Two sentences on what the day feels like' },
            reasons: { type: 'array', items: { type: 'string' }, description: '2 to 4 short reasons this fits this particular date' },
            tips: { type: 'array', items: { type: 'string' }, description: '0 to 3 practical tips' },
            stops: { type: 'array', items: STOP_SCHEMA, description: '1 to 4 stops in visiting order' },
          },
        },
      },
    },
  },
}

// Client-side validation of the tool input (the input is streamed, so it is not guaranteed complete).
const StopZ = z.object({
  curated_id: z.string().nullable(),
  name: z.string().min(1),
  town: z.string(),
  state: z.enum(STATES),
  lat: z.number(),
  lon: z.number(),
  region_id: z.string(),
  category: z.enum(CATEGORIES),
  setting: z.enum(['outdoor', 'indoor', 'mixed']),
  meal: z.enum(['none', 'breakfast', 'lunch', 'dinner']),
  drive_minutes_from_lebanon: z.number().nullable(),
  open: z.string().nullable(),
  close: z.string().nullable(),
  duration_minutes: z.number(),
  hike: z
    .object({ miles: z.number(), gain_ft: z.number(), summit_ft: z.number().nullable(), difficulty: z.enum(['easy', 'moderate', 'strenuous']), above_treeline: z.boolean() })
    .nullable(),
  description: z.string(),
  verified: z.string(),
  source_url: z.string().nullable(),
})
const PlanZ = z.object({
  itineraries: z.array(
    z.object({ title: z.string(), summary: z.string(), reasons: z.array(z.string()), tips: z.array(z.string()), stops: z.array(StopZ).min(1) }),
  ),
})
type StopIn = z.infer<typeof StopZ>
type ItinIn = z.infer<typeof PlanZ>['itineraries'][number]

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** Turn a submitted stop into a Place: the curated entry if it is one, otherwise a found-place snapshot. */
export function stopToPlace(s: StopIn): Place {
  const curated = s.curated_id ? resolvePlaceId(s.curated_id) : null
  if (curated) return PLACE_BY_ID[curated]
  const tags = ['found online']
  if (s.meal !== 'none') tags.push(s.meal)
  return {
    id: `found:${slug(s.name)}-${slug(s.town)}`,
    name: s.name,
    state: s.state,
    region: REGION_BY_ID[s.region_id] ? s.region_id : 'upper-valley',
    lat: s.lat,
    lon: s.lon,
    driveMin: Math.round(s.drive_minutes_from_lebanon ?? 0),
    category: s.category,
    tags,
    setting: s.setting,
    durationMin: Math.max(15, Math.round(s.duration_minutes)),
    ...(s.open && HHMM.test(s.open) ? { open: s.open } : {}),
    ...(s.close && HHMM.test(s.close) ? { close: s.close } : {}),
    ...(s.hike
      ? { hike: { miles: s.hike.miles, gainFt: s.hike.gain_ft, difficulty: s.hike.difficulty, aboveTreeline: s.hike.above_treeline, ...(s.hike.summit_ft ? { summitFt: s.hike.summit_ft } : {}) } }
      : {}),
    description: s.description,
    ...(s.source_url && /^https?:\/\//.test(s.source_url) ? { url: s.source_url } : {}),
    verified: s.verified,
    source: 'claude',
  }
}

// ---- Prompt ---------------------------------------------------------------------------------

const SYSTEM = `You plan day trips for a couple who just moved to Lebanon, New Hampshire from Wisconsin. They want to see as much of New England as they can, one day trip at a time. Overnight trips are not an option.

What they enjoy:
- Hiking at a moderate to strenuous level (4000-footers are welcome when conditions allow)
- Historic towns, villages, museums and historic sites
- Food that shows off the region: farm stands, local honey and maple, cheese, cider, fresh seafood
- Seasonal events and the things each season is known for (foliage, sugaring, apple picking, holiday events, winter carnivals)
They are happy with either one big destination or several smaller stops.

You get a list of curated ideas the app already knows are in season and in reach, plus the weather and daylight for the date. Treat the list as a starting point, not a limit. Look for what is special about THIS date: events happening that day, places that are open now, seasonal things. Especially in winter and shoulder seasons, when many curated places are closed, finding good off-list options is the main job.

Use web search to check anything you're not sure of: that a place is open on that date and its hours that day, and this year's dates for events. Don't use a place or event you couldn't confirm is open or happening on that date, unless it's always accessible (a trail, a scenic road, a town). Be efficient: about 10 searches in total is plenty, and curated places rarely need checking except around holidays or seasonal openings and closings.

How to plan:
- Give exactly 3 itineraries, each centered on a different region (unless they named destinations; see the request), and make them different in character (for example, a hike day, a towns-and-food day and an event day).
- Each itinerary has 1 to 4 stops in visiting order, close to one another (within about 45 minutes).
- At most one big hike per day, and no more than two meals. Put meals at sensible times: breakfast places early, lunch around noon, dinner after 5.
- Respect the weather: steer outdoor plans toward regions with a better forecast, and use indoor-leaning plans if the weather is bad everywhere. Above-treeline hikes need good visibility and moderate wind.
- Respect daylight: in the cold months a hike must finish about 45 minutes before sunset.
- Stay within the day's driving reach. Total driving is capped at 6 hours.
- Favor regions and places they haven't been to yet, but a great fit beats novelty.
- For a curated stop, set curated_id and copy its basic details. For a stop you found, set curated_id to null and give accurate coordinates for the place itself (or its trailhead), the region it's closest to, hours for that date, and the source page you checked.
- The app works out drive times and the schedule, and checks every plan. If it reports problems, fix just those plans and submit all 3 again.
- Be specific and warm, and keep titles and summaries short. Don't invent facts.
- When writing summaries, refer to the couple in second person (for example, "This is a new region for you.")
- When you're ready, call submit_plan. Don't write the plan out as text.`

function regionLines(): string {
  return REGIONS.map((r) => `- ${r.id}: ${r.name} (${r.state})`).join('\n')
}

function candidateLines(ctx: PlanContext): string {
  const sorted = [...ctx.scores.values()].sort((a, b) => b.score - a.score)
  // Always include curated matches for named destinations, even if they rank lower.
  const dest = ctx.destinations
  const top = [...new Set([...sorted.filter((s) => dest?.placeIds.has(s.place.id)), ...sorted.slice(0, 45)])]
  return top
    .map((s) => {
      const p = s.place
      const bits = [
        p.id,
        p.name,
        `region=${p.region}`,
        p.category,
        p.setting,
        `drive=${p.driveMin}m`,
        p.hike ? `hike ${p.hike.miles}mi/${p.hike.gainFt}ft${p.hike.summitFt ? ` to ${p.hike.summitFt}ft` : ''} ${p.hike.difficulty}${p.hike.aboveTreeline ? ' exposed' : ''} ~${hikeMinutes(p)}m` : `visit ~${p.durationMin}m`,
        p.open ? `typical hours ${p.open}-${p.close ?? '?'}` : '',
        `tags: ${p.tags.join(', ')}`,
        s.reasons.length ? `why now: ${s.reasons.join('; ')}` : '',
        ctx.history.visitedPlaces.has(p.id) ? 'ALREADY VISITED' : '',
      ]
      return '- ' + bits.filter(Boolean).join(' | ')
    })
    .join('\n')
}

function destinationLines(ctx: PlanContext): string {
  const d = ctx.destinations
  if (!d) return ''
  const matched = [...d.placeIds].map((id) => PLACE_BY_ID[id])
  const closed = unavailableDestinations(ctx)
  const lines = [
    `They want this day built around: ${d.terms.map((t) => `"${t}"`).join(', ')}.`,
    '- Every itinerary must include at least one of these (the place itself, or for a town or area, somewhere in it).',
    '- The 3 itineraries may share a region and even the destination itself. Vary them by what you pair with it, or the approach (a different hike, a different food stop, a different order).',
    `- Because they asked for these, the reach is extended to ${ctx.capMin} minutes each way. The 6-hour daily driving cap still applies.`,
    "- If a destination is closed on this date, beyond reach, or can't fit, plan around the others and say why in that itinerary's reasons.",
  ]
  if (matched.length) lines.push(`- Curated places matching their destinations: ${matched.map((p) => `${p.id} (${p.name})`).join('; ')}.`)
  if (closed.length) lines.push(`- Not available on this date per the curated list: ${closed.map((p) => p.name).join('; ')}.`)
  if (d.regionIds.size) lines.push(`- Matching regions: ${[...d.regionIds].join(', ')}.`)
  if (d.unmatched.length) lines.push(`- Not in the curated list (find them online): ${d.unmatched.map((t) => `"${t}"`).join(', ')}.`)
  return lines.join('\n') + '\n\n'
}

function weatherLines(ctx: PlanContext): string {
  return REGIONS.filter((r) => [...ctx.scores.values()].some((s) => s.place.region === r.id))
    .map((r) => {
      const any = [...ctx.scores.values()].find((s) => s.place.region === r.id)!
      return `- ${r.id} (${r.zone}): ${weatherLine(any.weather)}`
    })
    .join('\n')
}

function historyLines(ctx: PlanContext, trips: Trip[]): string {
  if (trips.length === 0) return 'No trips logged yet. Everything is new to them.'
  const visited = Object.entries(ctx.history.regionVisits)
    .map(([r, n]) => `${REGION_BY_ID[r]?.name ?? r} (${n})`)
    .join(', ')
  const places = [...new Set(trips.flatMap((t) => [...tripPlaces(t).map((p) => p.name), ...t.customPlaces.map((c) => c.name)]))].slice(0, 80)
  const recent = [...trips]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5)
    .map((t) => `${t.date}: ${t.title}${t.rating ? ` (rated ${t.rating}/5)` : ''}${t.notes ? ` - "${t.notes.slice(0, 120)}"` : ''}`)
    .join('\n  ')
  return `Regions visited (trip count): ${visited}.\nPlaces already visited: ${places.join('; ')}.\nRecent trips:\n  ${recent}`
}

// ---- The planning loop ----------------------------------------------------------------------

export type Progress = { kind: 'search'; query: string } | { kind: 'status'; text: string }

export interface AIPlanResult {
  itineraries: Itinerary[]
  rejected: string[]
  searches: number
}

const MAX_TURNS = 8

export async function planWithClaude(
  ctx: PlanContext,
  trips: Trip[],
  apiKey: string,
  model: string,
  onProgress: (p: Progress) => void = () => {},
  /** For tests: a stand-in client. */
  clientOverride?: Anthropic,
): Promise<AIPlanResult> {
  const client = clientOverride ?? new Anthropic({ apiKey, dangerouslyAllowBrowser: true })
  const { req, daylight, capMin } = ctx
  const focusText = {
    any: 'No particular focus; give them a varied mix.',
    outdoors: 'They want to be outdoors today.',
    food: 'They want a food-focused day.',
    towns: 'They want towns, history and museums today.',
    events: "They want whatever's special about this date: events and seasonal things.",
  }[req.focus]

  const holiday = holidayNote(req.date)
  const user = `Plan a day trip for ${fmtDateLong(req.date)}, ${req.date.slice(0, 4)} (${req.date}).
They'd like to leave home around ${fmtTime(req.departMin)}. Sunrise is at ${fmtTime(daylight.sunrise)} and sunset at ${fmtTime(daylight.sunset)} (${daylight.hours.toFixed(1)} hours of daylight). The farthest one-way drive today is ${capMin} minutes.
${focusText}${holiday ? `\n${holiday}` : ''}

Weather by region:
${weatherLines(ctx)}

Regions (use these ids for region_id):
${regionLines()}

Their history:
${historyLines(ctx, trips)}

${destinationLines(ctx)}Curated ideas that are in season and in reach (id | name | region | category | setting | drive from home | time needed | typical hours | tags | why now):
${candidateLines(ctx)}`

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: user }]
  const accepted: Itinerary[] = []
  const rejected: string[] = []
  let searches = 0
  let repairs = 0
  let nudged = false
  let schemaRetried = false

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const stream = client.beta.messages.stream({
      model,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      tools: [
        {
          type: 'web_search_20260209',
          name: 'web_search',
          max_uses: 12,
          user_location: { type: 'approximate', city: 'Lebanon', region: 'New Hampshire', country: 'US', timezone: 'America/New_York' },
        },
        SUBMIT_TOOL,
      ],
      output_config: { effort: 'medium' },
      messages,
    })
    stream.on('contentBlock', (block) => {
      if (block.type === 'server_tool_use' && block.name === 'web_search') {
        searches++
        const q = (block.input as { query?: string })?.query
        if (q) onProgress({ kind: 'search', query: q })
      }
    })
    const msg = await stream.finalMessage()

    if (msg.stop_reason === 'refusal') throw new Error('Claude declined to plan this trip.')
    if (msg.stop_reason === 'max_tokens') throw new Error("Claude's answer was cut off.")
    if (msg.stop_reason === 'schema_enforcement_failed') {
      // The submission never matched the tool's schema. Discard it (don't add it to the history) and ask once more.
      if (schemaRetried) throw new Error("Claude's plan came back in the wrong format.")
      schemaRetried = true
      continue
    }
    messages.push({ role: 'assistant', content: msg.content })
    if (msg.stop_reason === 'pause_turn') continue

    const call = msg.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use' && b.name === 'submit_plan')
    if (!call) {
      if (nudged) break
      nudged = true
      messages.push({ role: 'user', content: 'Please submit the itineraries with the submit_plan tool.' })
      continue
    }

    onProgress({ kind: 'status', text: 'Checking the plans against drive times, daylight and hours…' })
    const parsed = PlanZ.safeParse(call.input)
    if (!parsed.success) {
      if (repairs >= 1) break
      repairs++
      messages.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: call.id, is_error: true, content: `The submission didn't match the schema: ${parsed.error.message.slice(0, 600)}. Please submit again.` }] })
      continue
    }

    const problems: string[] = []
    parsed.data.itineraries.slice(0, 3).forEach((it: ItinIn, i: number) => {
      const places = it.stops.slice(0, 4).map(stopToPlace)
      const r = itineraryFromPlaces(places, ctx, { title: it.title, summary: it.summary, reasons: it.reasons, tips: it.tips })
      if (!r.itinerary) {
        problems.push(`Itinerary ${i + 1} ("${it.title}"): ${r.problem}`)
        return
      }
      const region = r.itinerary.regionIds[0]
      // With named destinations, plans may share a region; otherwise each needs its own.
      const dup = accepted.find((a) => a.id === r.itinerary!.id || (!ctx.destinations && a.regionIds[0] === region))
      if (dup) {
        if (dup.id !== r.itinerary.id) problems.push(`Itinerary ${i + 1} ("${it.title}"): same region as "${dup.title}"; choose a different region`)
        return
      }
      accepted.push(r.itinerary)
    })
    if (accepted.length >= 3 || problems.length === 0 || repairs >= 1) {
      if (problems.length) rejected.push(...problems)
      break
    }
    repairs++
    onProgress({ kind: 'status', text: `Asking Claude to fix ${problems.length} plan${problems.length > 1 ? 's' : ''}…` })
    messages.push({
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: call.id,
          content: `${accepted.length} itinerar${accepted.length === 1 ? 'y passed' : 'ies passed'} the checks. These did not:\n${problems.join('\n')}\n\nSubmit all 3 again, keeping the ones that passed and fixing or replacing the others.${ctx.destinations ? '' : ` Already accepted regions: ${accepted.map((a) => a.regionIds[0]).join(', ') || 'none'}.`}`,
        },
      ],
    })
  }

  return { itineraries: accepted.slice(0, 3), rejected, searches }
}

export function friendlyError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return 'Your Anthropic API key was rejected. Check it in Settings.'
  if (e instanceof Anthropic.PermissionDeniedError) return "Your API key doesn't have access to this model."
  if (e instanceof Anthropic.RateLimitError) return 'Anthropic rate limit reached. Try again in a minute.'
  if (e instanceof Anthropic.BadRequestError) return `Anthropic rejected the request: ${e.message}`
  if (e instanceof Anthropic.APIConnectionError) return "Couldn't reach Anthropic. Check your connection."
  if (e instanceof Anthropic.APIError) return `Anthropic error ${e.status}: ${e.message}`
  return e instanceof Error ? e.message : String(e)
}
