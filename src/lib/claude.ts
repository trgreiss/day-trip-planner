import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { PLACE_BY_ID } from '../data/places'
import { REGION_BY_ID } from '../data/regions'
import type { Itinerary } from './plan-types'
import { itineraryFromIds, type PlanContext } from './planner'
import { hikeMinutes } from './scoring'
import type { Trip } from './storage'
import { fmtDateLong, fmtTime } from './time'
import { weatherLine } from './weather'

const PlanSchema = z.object({
  itineraries: z
    .array(
      z.object({
        title: z.string().describe('Short, evocative title, e.g. "Franconia Ridge & a Sugar Hill breakfast"'),
        stop_ids: z.array(z.string()).describe('Place ids from the candidate list, in visiting order (1 to 4 stops)'),
        summary: z.string().describe('Two sentences on what the day feels like'),
        reasons: z.array(z.string()).describe('2 to 4 short reasons this fits this particular date'),
        tips: z.array(z.string()).describe('0 to 3 practical tips: gear, parking, what to order, what to check'),
      }),
    )
    .describe('Exactly 3 itineraries, each centered on a different region'),
})

const SYSTEM = `You plan day trips for a couple who just moved to Lebanon, New Hampshire from Wisconsin. They want to see as much of New England as they can, one day trip at a time. Overnight trips are not an option.

What they enjoy:
- Hiking at a moderate to strenuous level (4000-footers are welcome when conditions allow)
- Historic towns, villages, museums and historic sites
- Food that shows off the region: farm stands, local honey and maple, cheese, cider, fresh seafood
- Seasonal events and the things each season is known for (foliage, sugaring, apple picking, winter carnivals)
They are happy with either one big destination or several smaller stops.

How to plan:
- Use only places from the candidate list, and refer to them by id. Every candidate is open on the date and within reach.
- Give exactly 3 itineraries, each centered on a different region, and make them different in character (for example, a hike day, a towns-and-food day and a coast day).
- Each itinerary has 1 to 4 stops, listed in the order to visit them, with stops reasonably close to one another (within about 45 minutes).
- At most one big hike per day, and no more than two meals. Put meals at sensible times: breakfast places early, lunch around noon, dinner after 5.
- Respect the weather: steer outdoor plans toward regions with a better forecast, and use indoor-leaning plans if the weather is bad everywhere. Above-treeline hikes need good visibility and moderate wind.
- Respect daylight: a hike must finish well before sunset.
- Favor regions and places they haven't been to yet, but a great fit beats novelty.
- The app works out drive times and the schedule itself, and checks it. Total driving is capped at 6 hours.
- Be specific and warm in titles and summaries, and keep them short. Do not invent facts about places beyond what the candidate list says.
- When writing summaries, refer to the couple in second person (for example, "This is a new region for you.")`

function candidateLines(ctx: PlanContext): string {
  const top = [...ctx.scores.values()].sort((a, b) => b.score - a.score).slice(0, 70)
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
        p.open ? `hours ${p.open}-${p.close ?? '?'}` : '',
        `tags: ${p.tags.join(', ')}`,
        s.reasons.length ? `why now: ${s.reasons.join('; ')}` : '',
        ctx.history.visitedPlaces.has(p.id) ? 'ALREADY VISITED' : '',
        `fit=${s.score.toFixed(2)}`,
      ]
      return '- ' + bits.filter(Boolean).join(' | ')
    })
    .join('\n')
}

function weatherLines(ctx: PlanContext): string {
  const regions = new Set([...ctx.scores.values()].map((s) => s.place.region))
  return [...regions]
    .map((r) => {
      const any = [...ctx.scores.values()].find((s) => s.place.region === r)!
      return `- ${r} (${REGION_BY_ID[r].name}, ${REGION_BY_ID[r].zone}): ${weatherLine(any.weather)}`
    })
    .join('\n')
}

function historyLines(ctx: PlanContext, trips: Trip[]): string {
  if (trips.length === 0) return 'No trips logged yet. Everything is new to them.'
  const visited = Object.entries(ctx.history.regionVisits)
    .map(([r, n]) => `${REGION_BY_ID[r]?.name ?? r} (${n})`)
    .join(', ')
  const recent = [...trips]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5)
    .map((t) => `${t.date}: ${t.title}${t.rating ? ` (rated ${t.rating}/5)` : ''}`)
    .join('; ')
  return `Regions visited (trip count): ${visited}.\nRecent trips: ${recent}.`
}

export interface AIPlanResult {
  itineraries: Itinerary[]
  rejected: string[]
}

export async function planWithClaude(ctx: PlanContext, trips: Trip[], apiKey: string, model: string): Promise<AIPlanResult> {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true })
  const { req, daylight, capMin } = ctx
  const focusText = {
    any: 'No particular focus; give them a varied mix.',
    outdoors: 'They want to be outdoors today.',
    food: 'They want a food-focused day.',
    towns: 'They want towns, history and museums today.',
    events: "They want whatever's special about this time of year: events and seasonal things.",
  }[req.focus]

  const user = `Plan a day trip for ${fmtDateLong(req.date)} (${req.date}).
They'd like to leave home around ${fmtTime(req.departMin)}. Sunrise is at ${fmtTime(daylight.sunrise)} and sunset at ${fmtTime(daylight.sunset)} (${daylight.hours.toFixed(1)} hours of daylight). The farthest one-way drive today is ${capMin} minutes.
${focusText}

Weather by region:
${weatherLines(ctx)}

Their history:
${historyLines(ctx, trips)}

Candidates (id | name | region | category | setting | drive from home | time needed | hours | tags | why now | fit score from the app's own ranking):
${candidateLines(ctx)}`

  const response = await client.beta.messages.parse({
    model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    messages: [{ role: 'user', content: user }],
    output_config: { effort: 'medium', format: betaZodOutputFormat(PlanSchema) },
  })

  if (response.stop_reason === 'refusal') throw new Error('Claude declined to plan this trip.')
  const parsed = response.parsed_output
  if (!parsed) throw new Error("Claude's answer couldn't be read.")

  const itineraries: Itinerary[] = []
  const rejected: string[] = []
  for (const s of parsed.itineraries.slice(0, 3)) {
    const ids = s.stop_ids.filter((id) => PLACE_BY_ID[id])
    const r = itineraryFromIds(ids, ctx, { title: s.title, summary: s.summary, reasons: s.reasons, tips: s.tips })
    if (r.itinerary && !itineraries.some((i) => i.regionIds[0] === r.itinerary!.regionIds[0])) itineraries.push(r.itinerary)
    else rejected.push(`"${s.title}": ${r.problem ?? 'same region as another suggestion'}`)
  }
  return { itineraries, rejected }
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
