import { useMemo, useState } from 'react'
import { HOME } from '../data/regions'
import { getDaylight, maxOneWayMinutes } from '../lib/daylight'
import type { Focus, Itinerary } from '../lib/plan-types'
import { buildContext, planWithRules } from '../lib/planner'
import { buildHistory } from '../lib/scoring'
import type { Settings, Trip } from '../lib/storage'
import { addDays, dayOfWeek, fmtDateLong, fmtDuration, fmtTime, hhmmToMin, minToHHMM, todayISO } from '../lib/time'
import { fetchForecast, type Forecast } from '../lib/weather'
import ItineraryCard from './ItineraryCard'

const FOCI: { id: Focus; label: string }[] = [
  { id: 'any', label: 'Surprise us' },
  { id: 'outdoors', label: 'Outdoors' },
  { id: 'food', label: 'Food & farms' },
  { id: 'towns', label: 'Towns & history' },
  { id: 'events', label: 'Seasonal & events' },
]

function quickDates(today: string) {
  const dow = dayOfWeek(today)
  const sat = addDays(today, dow === 6 ? 0 : (6 - dow + 7) % 7)
  const sun = addDays(today, dow === 0 ? 0 : 7 - dow)
  return [
    { label: 'Today', date: today },
    { label: 'Tomorrow', date: addDays(today, 1) },
    { label: 'Saturday', date: sat },
    { label: 'Sunday', date: sun },
  ]
}

interface Props {
  settings: Settings
  trips: Trip[]
  onSaveTrip: (t: Trip) => void
}

export default function PlanPage({ settings, trips, onSaveTrip }: Props) {
  const today = todayISO()
  const quick = quickDates(today)
  const [date, setDate] = useState(quick[2].date)
  const [depart, setDepart] = useState(settings.departTime)
  const [focus, setFocus] = useState<Focus>('any')
  const [busy, setBusy] = useState(false)
  const [plans, setPlans] = useState<Itinerary[] | null>(null)
  const [plannedFor, setPlannedFor] = useState<string>('')
  const [notices, setNotices] = useState<{ text: string; error?: boolean }[]>([])
  const [progress, setProgress] = useState<string[]>([])

  const daylight = useMemo(() => getDaylight(date, HOME.lat, HOME.lon), [date])
  const reach = maxOneWayMinutes(daylight.hours, settings.maxOneWayOverride)
  const daysOut = Math.round((Date.parse(date) - Date.parse(today)) / 86400000)

  async function plan() {
    setBusy(true)
    setNotices([])
    const notes: { text: string; error?: boolean }[] = []
    let forecast: Forecast | null = null
    try {
      forecast = await fetchForecast()
    } catch {
      notes.push({ text: "Couldn't load the forecast, so these plans use typical weather for the season." })
    }
    if (daysOut > 15) notes.push({ text: "That's beyond the 16-day forecast, so these plans use typical weather for the season. Check back closer to the day." })
    if (daysOut < 0) notes.push({ text: "That date is in the past. You'll see what would have been suggested." })

    const history = buildHistory(trips)
    const ctx = buildContext({ date, departMin: hhmmToMin(depart), focus }, forecast, history, settings.maxOneWayOverride)
    let result: Itinerary[] = []
    if (settings.useAI && settings.apiKey) {
      // The SDK is only downloaded once someone actually uses the AI planner.
      const { friendlyError, planWithClaude } = await import('../lib/claude')
      setProgress(['Claude is looking at the weather, daylight and ideas for the day…'])
      try {
        const ai = await planWithClaude(ctx, trips, settings.apiKey, settings.model, (p) =>
          setProgress((ps) => [...ps, p.kind === 'search' ? `Searched the web: “${p.query}”` : p.text]),
        )
        result = ai.itineraries
        if (ai.rejected.length) notes.push({ text: `Replaced ${ai.rejected.length} of Claude's ideas with built-in plans because they didn't pass the checks: ${ai.rejected.join('; ')}.` })
      } catch (e) {
        notes.push({ text: `The AI planner didn't work this time, so these plans come from the built-in rules. ${friendlyError(e)}`, error: true })
      }
    } else if (settings.useAI && !settings.apiKey) {
      notes.push({ text: 'Add an Anthropic API key in Settings to have Claude plan these. For now they come from the built-in rules.' })
    }
    if (result.length < 3) result = [...result, ...planWithRules(ctx, 3, result)]
    if (result.length === 0) notes.push({ text: 'Nothing fits that day. Try a later departure, a different focus or another date.', error: true })
    setPlans(result)
    setPlannedFor(date)
    setNotices(notes)
    setProgress([])
    setBusy(false)
  }

  const dayStart = 4 * 60
  const dayLen = 20 * 60 - dayStart
  return (
    <div className="stack">
      <section className="hero">
        <h1>Where to today?</h1>
        <p className="muted">Three day trips from Lebanon, fitted to the date's weather, daylight and season.</p>
      </section>

      <section className="card stack" aria-label="Trip options">
        <div className="field">
          <span className="label">Date</span>
          <div className="row">
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Trip date" />
            <div className="chips">
              {quick.map((q) => (
                <button key={q.label} className="chip" aria-pressed={date === q.date} onClick={() => setDate(q.date)}>
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="depart">Leave around</label>
            <input id="depart" type="time" value={depart} step={900} onChange={(e) => e.target.value && setDepart(minToHHMM(hhmmToMin(e.target.value)))} />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <span className="label">Focus</span>
            <div className="chips">
              {FOCI.map((f) => (
                <button key={f.id} className="chip" aria-pressed={focus === f.id} onClick={() => setFocus(f.id)}>
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div>
          <div className="dayline">
            <span>{fmtDateLong(date)}</span>
            <span>
              Sunrise <b>{fmtTime(daylight.sunrise)}</b>
            </span>
            <span>
              Sunset <b>{fmtTime(daylight.sunset)}</b>
            </span>
            <span>
              Daylight <b>{fmtDuration(daylight.hours * 60)}</b>
            </span>
            <span>
              Reach <b>up to {fmtDuration(reach)}</b> each way
            </span>
          </div>
          <div className="daybar" aria-hidden="true">
            <span style={{ left: `${((daylight.sunrise - dayStart) / dayLen) * 100}%`, width: `${((daylight.sunset - daylight.sunrise) / dayLen) * 100}%` }} />
          </div>
        </div>
        <div>
          <button className="btn" onClick={plan} disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? (settings.useAI && settings.apiKey ? 'Claude is planning…' : 'Planning…') : 'Plan my day'}
          </button>
        </div>
      </section>

      <div aria-live="polite" className="stack">
        {busy && progress.length > 0 && (
          <div className="card small">
            <div className="label" style={{ marginBottom: 6 }}>
              Working on it · this can take a minute or two
            </div>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {progress.slice(-8).map((p, i) => (
                <li key={i} className={i === Math.min(progress.length, 8) - 1 ? '' : 'muted'}>
                  {p}
                </li>
              ))}
            </ul>
          </div>
        )}
        {notices.map((n, i) => (
          <div key={i} className={n.error ? 'notice error' : 'notice'}>
            {n.text}
          </div>
        ))}
        {plans?.map((p, i) => (
          <ItineraryCard key={p.id + i} itinerary={p} rank={i + 1} date={plannedFor} onSaveTrip={onSaveTrip} saved={trips.some((t) => t.itinerary?.id === p.id && t.date === plannedFor)} />
        ))}
      </div>
    </div>
  )
}
