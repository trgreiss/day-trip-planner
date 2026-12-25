import type { Itinerary } from './plan-types'
import type { Notice, PlanInput, PlanSet } from './plan-history'
import { buildContext, planWithRules, unavailableDestinations } from './planner'
import { holidayNote } from './holidays'
import { buildHistory } from './scoring'
import { newId, type Settings, type Trip } from './storage'
import { hhmmToMin, todayISO } from './time'
import { fetchForecast, type Forecast } from './weather'

/**
 * One full planning run: forecast, then Claude (if set up), then the rules to fill any gaps.
 * Never throws; problems become notices. Lives outside any page so a run keeps going
 * (and its result is saved) even if the user switches pages.
 */
export async function runPlan(input: PlanInput, settings: Settings, trips: Trip[], onProgress: (line: string) => void): Promise<PlanSet> {
  const notices: Notice[] = []
  const today = todayISO()
  const daysOut = Math.round((Date.parse(input.date) - Date.parse(today)) / 86400000)

  let forecast: Forecast | null = null
  try {
    forecast = await fetchForecast()
  } catch {
    notices.push({ text: "Couldn't load the forecast, so these plans use typical weather for the season." })
  }
  if (daysOut > 15) notices.push({ text: "That's beyond the 16-day forecast, so these plans use typical weather for the season. Check back closer to the day." })
  if (daysOut < 0) notices.push({ text: "That date is in the past. You'll see what would have been suggested." })

  const holiday = holidayNote(input.date)
  if (holiday) notices.push({ text: holiday })

  const ctx = buildContext({ date: input.date, departMin: hhmmToMin(input.depart), focus: input.focus, destinations: input.destinations }, forecast, buildHistory(trips), settings.maxOneWayOverride)
  const useAI = settings.useAI && !!settings.apiKey
  let result: Itinerary[] = []
  let searches = 0
  let model: string | null = null

  if (useAI) {
    // The SDK is only downloaded once someone actually uses the AI planner.
    const { friendlyError, planWithClaude } = await import('./claude')
    onProgress('Claude is looking at the weather, daylight and ideas for the day…')
    try {
      const ai = await planWithClaude(ctx, trips, settings.apiKey, settings.model, (p) => onProgress(p.kind === 'search' ? `Searched the web: “${p.query}”` : p.text))
      result = ai.itineraries
      searches = ai.searches
      model = settings.model
      if (ai.rejected.length) notices.push({ text: `Replaced ${ai.rejected.length} of Claude's ideas with built-in plans because they didn't pass the checks: ${ai.rejected.join('; ')}.` })
    } catch (e) {
      notices.push({ text: `The AI planner didn't work this time, so these plans come from the built-in rules. ${friendlyError(e)}`, error: true })
    }
  } else if (settings.useAI) {
    notices.push({ text: 'Add an Anthropic API key in Settings to have Claude plan these. For now they come from the built-in rules.' })
  }

  const rulesUsed = result.length < 3
  if (rulesUsed) result = [...result, ...planWithRules(ctx, 3, result)]

  if (ctx.destinations && (rulesUsed || !useAI)) {
    const closed = unavailableDestinations(ctx)
    if (closed.length) notices.push({ text: `Not available on this date: ${closed.map((p) => p.name).join(', ')} (closed for the season or a holiday, or not running that day).` })
    if (ctx.destinations.unmatched.length && !useAI) {
      notices.push({ text: `The built-in list doesn't include ${ctx.destinations.unmatched.map((t) => `"${t}"`).join(', ')}. With an API key, Claude can look those up and plan around them.` })
    }
  }
  if (result.length === 0) notices.push({ text: 'Nothing fits that day. Try a later departure, a different focus or destination, or another date.', error: true })

  return { id: newId(), createdAt: new Date().toISOString(), input, itineraries: result, notices, model, searches }
}
