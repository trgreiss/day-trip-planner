import { useMemo, useState } from 'react'
import { PLACES, PLACE_BY_ID } from '../data/places'
import { REGIONS, REGION_BY_ID } from '../data/regions'
import type { Place } from '../data/types'
import { type CustomPlace, newId, type Trip } from '../lib/storage'
import { fmtDateLong, todayISO } from '../lib/time'

interface Props {
  trips: Trip[]
  onAdd: (t: Trip) => void
  onUpdate: (t: Trip) => void
  onDelete: (id: string) => void
}

export default function TripsPage({ trips, onAdd, onUpdate, onDelete }: Props) {
  const [editing, setEditing] = useState<Trip | 'new' | null>(null)
  const sorted = [...trips].sort((a, b) => b.date.localeCompare(a.date))

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h1>Your trips</h1>
        {!editing && (
          <button className="btn" onClick={() => setEditing('new')}>
            Add a trip
          </button>
        )}
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Log every day trip, including ones you planned without the app. They count toward your coverage map, and the planner steers toward places you haven't seen.
      </p>

      {editing && (
        <TripForm
          initial={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSave={(t) => {
            if (editing === 'new') onAdd(t)
            else onUpdate(t)
            setEditing(null)
          }}
        />
      )}

      {sorted.length === 0 && !editing && <div className="card muted">No trips yet. Plan one, or add one you've already taken.</div>}

      {sorted.map((t) => (
        <article key={t.id} className="card trip">
          <div className="trip-head">
            <h2 style={{ fontSize: '1.2rem' }}>{t.title}</h2>
            <span className="muted small">{fmtDateLong(t.date)}, {t.date.slice(0, 4)}</span>
          </div>
          <div className="chips">
            {t.regionIds.map((r) => (
              <span key={r} className="tag">
                {REGION_BY_ID[r]?.name ?? r}
              </span>
            ))}
            {t.source === 'manual' && <span className="tag gold">Added by hand</span>}
          </div>
          {(t.placeIds.length > 0 || t.customPlaces.length > 0 || t.foundPlaces.length > 0) && (
            <div className="small">
              {[...t.placeIds.map((id) => PLACE_BY_ID[id]?.name ?? id), ...t.foundPlaces.map((p) => p.name), ...t.customPlaces.map((c) => c.name)].join(' · ')}
            </div>
          )}
          {t.rating && (
            <div className="stars" aria-label={`${t.rating} out of 5`}>
              {'★'.repeat(t.rating)}
              <span style={{ color: 'var(--line)' }}>{'★'.repeat(5 - t.rating)}</span>
            </div>
          )}
          {t.notes && <p style={{ margin: 0 }}>{t.notes}</p>}
          <div className="actions" style={{ marginTop: 4 }}>
            <button className="btn secondary small" onClick={() => setEditing(t)}>
              Edit
            </button>
            <button
              className="btn danger small"
              onClick={() => {
                if (confirm(`Delete "${t.title}"?`)) onDelete(t.id)
              }}
            >
              Delete
            </button>
          </div>
        </article>
      ))}
    </div>
  )
}

function TripForm({ initial, onSave, onCancel }: { initial: Trip | null; onSave: (t: Trip) => void; onCancel: () => void }) {
  const [date, setDate] = useState(initial?.date ?? todayISO())
  const [title, setTitle] = useState(initial?.title ?? '')
  const [placeIds, setPlaceIds] = useState<string[]>(initial?.placeIds ?? [])
  const [custom, setCustom] = useState<CustomPlace[]>(initial?.customPlaces ?? [])
  const [found, setFound] = useState<Place[]>(initial?.foundPlaces ?? [])
  const [extraRegions, setExtraRegions] = useState<string[]>(() => {
    if (!initial) return []
    const derived = new Set([...initial.placeIds.map((id) => PLACE_BY_ID[id]?.region), ...initial.customPlaces.map((c) => c.regionId), ...initial.foundPlaces.map((p) => p.region)])
    return initial.regionIds.filter((r) => !derived.has(r))
  })
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [rating, setRating] = useState<number | null>(initial?.rating ?? null)
  const [query, setQuery] = useState('')
  const [customName, setCustomName] = useState('')
  const [customRegion, setCustomRegion] = useState(REGIONS[0].id)
  const [error, setError] = useState('')

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = q ? PLACES.filter((p) => `${p.name} ${REGION_BY_ID[p.region].name} ${p.state}`.toLowerCase().includes(q)) : PLACES
    return [...list].sort((a, b) => Number(placeIds.includes(b.id)) - Number(placeIds.includes(a.id)) || a.name.localeCompare(b.name))
  }, [query, placeIds])

  const toggle = (id: string) => setPlaceIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))

  function submit() {
    const regionIds = [...new Set([...placeIds.map((id) => PLACE_BY_ID[id].region), ...found.map((p) => p.region), ...custom.map((c) => c.regionId), ...extraRegions])]
    if (regionIds.length === 0) {
      setError('Pick at least one place or region so the trip shows up on your coverage map.')
      return
    }
    const autoTitle = placeIds.length ? PLACE_BY_ID[placeIds[0]].name : found[0]?.name ?? custom[0]?.name ?? REGION_BY_ID[regionIds[0]].name
    onSave({
      id: initial?.id ?? newId(),
      date,
      title: title.trim() || autoTitle,
      placeIds,
      customPlaces: custom,
      foundPlaces: found,
      regionIds,
      notes: notes.trim(),
      rating,
      source: initial?.source ?? 'manual',
      itinerary: initial?.itinerary,
    })
  }

  return (
    <section className="card stack" aria-label={initial ? 'Edit trip' : 'Add a trip'}>
      <h2>{initial ? 'Edit trip' : 'Add a trip'}</h2>
      <div className="row">
        <div className="field">
          <label htmlFor="t-date">Date</label>
          <input id="t-date" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
        <div className="field" style={{ flex: 1, minWidth: 220 }}>
          <label htmlFor="t-title">Name (optional)</label>
          <input id="t-title" type="text" value={title} placeholder="e.g. Foliage drive and cider donuts" onChange={(e) => setTitle(e.target.value)} />
        </div>
      </div>

      <div className="field">
        <label htmlFor="t-search">Places you went</label>
        <input id="t-search" type="search" placeholder="Search places, towns or regions" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="picker" role="group" aria-label="Places">
          {matches.slice(0, 80).map((p) => (
            <label key={p.id}>
              <input type="checkbox" checked={placeIds.includes(p.id)} onChange={() => toggle(p.id)} />
              <span>
                {p.name} <span className="muted small">· {REGION_BY_ID[p.region].name}</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      {found.length > 0 && (
        <div className="field">
          <span className="label">Places Claude found</span>
          <div className="chips">
            {found.map((p) => (
              <button key={p.id} className="chip" onClick={() => setFound((fs) => fs.filter((x) => x.id !== p.id))} aria-label={`Remove ${p.name}`}>
                {p.name} · {REGION_BY_ID[p.region]?.name} ✕
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="field">
        <span className="label">Somewhere not on the list?</span>
        <div className="row">
          <input type="text" aria-label="Place name" placeholder="Place name" value={customName} onChange={(e) => setCustomName(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
          <select aria-label="Region" value={customRegion} onChange={(e) => setCustomRegion(e.target.value)}>
            {REGIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.state})
              </option>
            ))}
          </select>
          <button
            className="btn secondary"
            onClick={() => {
              if (!customName.trim()) return
              setCustom((c) => [...c, { name: customName.trim(), regionId: customRegion }])
              setCustomName('')
            }}
          >
            Add
          </button>
        </div>
        {custom.length > 0 && (
          <div className="chips">
            {custom.map((c, i) => (
              <button key={i} className="chip" onClick={() => setCustom((cs) => cs.filter((_, j) => j !== i))} aria-label={`Remove ${c.name}`}>
                {c.name} · {REGION_BY_ID[c.regionId].name} ✕
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="field">
        <span className="label">Other regions you passed through</span>
        <div className="chips">
          {REGIONS.map((r) => (
            <button key={r.id} className="chip" aria-pressed={extraRegions.includes(r.id)} onClick={() => setExtraRegions((x) => (x.includes(r.id) ? x.filter((y) => y !== r.id) : [...x, r.id]))}>
              {r.name}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span className="label">How was it?</span>
        <div className="chips">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className="chip" aria-pressed={rating === n} onClick={() => setRating(rating === n ? null : n)} aria-label={`${n} stars`}>
              {'★'.repeat(n)}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label htmlFor="t-notes">Notes</label>
        <textarea id="t-notes" value={notes} placeholder="What you loved, what to do differently next time" onChange={(e) => setNotes(e.target.value)} />
      </div>

      {error && <div className="notice error">{error}</div>}
      <div className="actions" style={{ marginTop: 0 }}>
        <button className="btn" onClick={submit}>
          Save trip
        </button>
        <button className="btn secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  )
}
