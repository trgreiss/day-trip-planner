import { useMemo, useState } from 'react'
import { HOME } from '../data/regions'
import { getDaylight, maxOneWayMinutes } from '../lib/daylight'
import { inputKey, parseDestinations, type PlanInput, type PlanSet } from '../lib/plan-history'
import type { Focus } from '../lib/plan-types'
import { ABSOLUTE_MAX_ONE_WAY } from '../lib/planner'
import { MODELS, type Settings, type Trip } from '../lib/storage'
import { addDays, dayOfWeek, fmtDateLong, fmtDuration, fmtTime, hhmmToMin, minToHHMM, todayISO } from '../lib/time'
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

function whenMade(iso: string): string {
  const d = new Date(iso)
  const mins = Math.round((Date.now() - d.getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const modelName = (id: string | null) => (id ? (MODELS.find((m) => m.id === id)?.label.split(' (')[0] ?? id) : 'built-in rules')
const focusLabel = (f: Focus) => FOCI.find((x) => x.id === f)?.label ?? f

interface Props {
  settings: Settings
  trips: Trip[]
  onSaveTrip: (t: Trip) => void
  draft: PlanInput
  onDraftChange: (d: PlanInput) => void
  planSets: PlanSet[]
  current: PlanSet | null
  onShow: (id: string) => void
  onDelete: (id: string) => void
  running: { input: PlanInput; progress: string[] } | null
  onPlan: (input: PlanInput) => void
}

export default function PlanPage({ settings, trips, onSaveTrip, draft, onDraftChange, planSets, current, onShow: showSet, onDelete, running, onPlan }: Props) {
  const today = todayISO()
  const quick = quickDates(today)
  const [destText, setDestText] = useState(draft.destinations.join(', '))
  const [duplicate, setDuplicate] = useState<PlanSet | null>(null)
  const onShow = (id: string) => {
    showSet(id)
    const s = planSets.find((p) => p.id === id)
    if (s) setDestText(s.input.destinations.join(', '))
  }
  const set = (patch: Partial<PlanInput>) => {
    setDuplicate(null)
    onDraftChange({ ...draft, ...patch })
  }

  const daylight = useMemo(() => getDaylight(draft.date, HOME.lat, HOME.lon), [draft.date])
  const hasDest = draft.destinations.length > 0
  const reach = hasDest ? ABSOLUTE_MAX_ONE_WAY : maxOneWayMinutes(daylight.hours, settings.maxOneWayOverride)
  const usesAI = settings.useAI && !!settings.apiKey

  function plan() {
    const input = { ...draft, destinations: parseDestinations(destText) }
    onDraftChange(input)
    // Claude runs cost money: if this exact request was already planned, offer the saved one first.
    const match = planSets.find((p) => inputKey(p.input) === inputKey(input))
    if (usesAI && match && !duplicate) {
      setDuplicate(match)
      return
    }
    setDuplicate(null)
    onPlan(input)
  }

  const dayStart = 4 * 60
  const dayLen = 20 * 60 - dayStart
  const busy = !!running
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
            <input type="date" value={draft.date} onChange={(e) => e.target.value && set({ date: e.target.value })} aria-label="Trip date" />
            <div className="chips">
              {quick.map((q) => (
                <button key={q.label} className="chip" aria-pressed={draft.date === q.date} onClick={() => set({ date: q.date })}>
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="depart">Leave around</label>
            <input id="depart" type="time" value={draft.depart} step={900} onChange={(e) => e.target.value && set({ depart: minToHHMM(hhmmToMin(e.target.value)) })} />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <span className="label">Focus</span>
            <div className="chips">
              {FOCI.map((f) => (
                <button key={f.id} className="chip" aria-pressed={draft.focus === f.id} onClick={() => set({ focus: f.id })}>
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="field">
          <label htmlFor="dest">Destinations (optional)</label>
          <input
            id="dest"
            type="text"
            value={destText}
            placeholder="e.g. Stowe, Ben & Jerry's  ·  or  Portland Head Light"
            onChange={(e) => {
              setDestText(e.target.value)
              set({ destinations: parseDestinations(e.target.value) })
            }}
          />
          <span className="muted small">
            Places, towns or areas to build the day around, separated by commas. All three plans will include at least one. Leave blank for open-ended ideas.
          </span>
        </div>
        <div>
          <div className="dayline">
            <span>{fmtDateLong(draft.date)}</span>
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
              Reach <b>up to {fmtDuration(reach)}</b> each way{hasDest ? ' (extended for your destinations)' : ''}
            </span>
          </div>
          <div className="daybar" aria-hidden="true">
            <span style={{ left: `${((daylight.sunrise - dayStart) / dayLen) * 100}%`, width: `${((daylight.sunset - daylight.sunrise) / dayLen) * 100}%` }} />
          </div>
        </div>
        <div className="actions" style={{ marginTop: 0 }}>
          <button className="btn" onClick={plan} disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? (usesAI ? 'Claude is planning…' : 'Planning…') : duplicate ? 'Plan again anyway' : 'Plan my day'}
          </button>
          {duplicate && !busy && (
            <button
              className="btn secondary"
              onClick={() => {
                onShow(duplicate.id)
                setDuplicate(null)
              }}
            >
              Show the saved plans
            </button>
          )}
        </div>
        {duplicate && !busy && (
          <div className="notice">
            You already planned this exact day {whenMade(duplicate.createdAt)}. Showing the saved plans is free; planning again uses API credits.
          </div>
        )}
      </section>

      <div aria-live="polite" className="stack">
        {running && (
          <div className="card small">
            <div className="label" style={{ marginBottom: 6 }}>
              Planning {fmtDateLong(running.input.date)} · this can take a minute or two · you can switch pages meanwhile
            </div>
            {running.progress.length > 0 && (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {running.progress.slice(-8).map((p, i, shown) => (
                  <li key={i} className={i === shown.length - 1 ? '' : 'muted'}>
                    {p}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {current && (
          <>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
              <h2 style={{ fontSize: '1.3rem' }}>Plans for {fmtDateLong(current.input.date)}</h2>
              <span className="muted small">
                Made {whenMade(current.createdAt)} by {modelName(current.model)}
                {current.searches ? ` · ${current.searches} web searches` : ''}
              </span>
            </div>
            {(current.input.destinations.length > 0 || current.input.focus !== 'any') && (
              <div className="chips">
                {current.input.focus !== 'any' && <span className="tag">{focusLabel(current.input.focus)}</span>}
                {current.input.destinations.map((d) => (
                  <span key={d} className="tag gold">
                    {d}
                  </span>
                ))}
              </div>
            )}
            {current.notices.map((n, i) => (
              <div key={i} className={n.error ? 'notice error' : 'notice'}>
                {n.text}
              </div>
            ))}
            {current.itineraries.map((p, i) => (
              <ItineraryCard
                key={p.id + i}
                itinerary={p}
                rank={i + 1}
                date={current.input.date}
                onSaveTrip={onSaveTrip}
                saved={trips.some((t) => t.itinerary?.id === p.id && t.date === current.input.date)}
              />
            ))}
          </>
        )}

        {planSets.length > 0 && (
          <details className="card" open={!current}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Recent plans ({planSets.length})</summary>
            <p className="muted small" style={{ margin: '6px 0 0' }}>
              Saved in this browser (the last 30). Reopening one is free.
            </p>
            <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
              {planSets.map((p) => (
                <li key={p.id} className="row" style={{ justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--line)' }}>
                  <div className="small" style={{ flex: 1, minWidth: 200 }}>
                    <b>{fmtDateLong(p.input.date)}</b>
                    {p.input.destinations.length > 0 && <> · {p.input.destinations.join(', ')}</>}
                    {p.input.focus !== 'any' && <> · {focusLabel(p.input.focus)}</>}
                    <div className="muted">
                      {p.itineraries.map((i) => i.title).join(' / ') || 'No plans'} · {modelName(p.model)} · made {whenMade(p.createdAt)}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn secondary small" onClick={() => onShow(p.id)} disabled={current?.id === p.id}>
                      {current?.id === p.id ? 'Showing' : 'Show'}
                    </button>
                    <button className="btn danger small" onClick={() => confirm('Delete these saved plans?') && onDelete(p.id)} aria-label={`Delete plans for ${p.input.date}`}>
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  )
}
