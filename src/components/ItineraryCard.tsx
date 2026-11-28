import { PLACE_BY_ID } from '../data/places'
import { REGION_BY_ID } from '../data/regions'
import type { Place } from '../data/types'
import type { Itinerary } from '../lib/plan-types'
import { stopMinutes } from '../lib/scoring'
import { newId, type Trip } from '../lib/storage'
import { fmtDuration, fmtTime, hhmmToMin } from '../lib/time'
import { FORECAST_CACHE_KEY, type Forecast, weatherFor, weatherLine } from '../lib/weather'

export function placeLink(p: Place): string {
  // Found places link to a search: their source link is shown separately.
  if (p.source === 'claude') return `https://www.google.com/search?q=${encodeURIComponent(`${p.name} ${p.state}`)}`
  return p.url ??`https://www.google.com/search?q=${encodeURIComponent(`${p.name} ${p.state}`)}`
}

function mapsLink(places: Place[]): string {
  const params = new URLSearchParams({
    api: '1',
    origin: 'Lebanon, NH',
    destination: 'Lebanon, NH',
    travelmode: 'driving',
    waypoints: places.map((p) => `${p.lat},${p.lon}`).join('|'),
  })
  return `https://www.google.com/maps/dir/?${params}`
}

const CATEGORY_LABEL: Record<string, string> = {
  hike: 'Hike', scenic: 'Scenic', coast: 'Coast', town: 'Town', museum: 'Museum', historic: 'Historic site',
  farm: 'Farm', maple: 'Maple', cheese: 'Cheese', seafood: 'Seafood', restaurant: 'Food', brewery: 'Drinks',
  winter: 'Winter sports', event: 'Event',
}

interface Props {
  itinerary: Itinerary
  rank: number
  date: string
  saved: boolean
  onSaveTrip: (t: Trip) => void
}

export default function ItineraryCard({ itinerary: it, rank, date, saved, onSaveTrip }: Props) {
  const places = it.stops.map((s) => s.place ?? PLACE_BY_ID[s.placeId])
  const regionNames = it.regionIds.map((r) => REGION_BY_ID[r].name)

  const forecast = readCachedForecast()

  function save() {
    onSaveTrip({
      id: newId(),
      date,
      title: it.title,
      placeIds: places.filter((p) => p.source !== 'claude').map((p) => p.id),
      customPlaces: [],
      foundPlaces: places.filter((p) => p.source === 'claude'),
      regionIds: it.regionIds,
      notes: '',
      rating: null,
      source: 'app',
      itinerary: it,
    })
  }

  return (
    <article className="card itinerary" aria-labelledby={`it-${it.id}`}>
      <div className="itin-head">
        <div>
          <div className="rank">Option {rank}</div>
          <h2 id={`it-${it.id}`}>{it.title}</h2>
        </div>
        <span className={it.source === 'ai' ? 'tag gold' : 'tag'}>{it.source === 'ai' ? 'Planned with Claude' : 'Planned by rules'}</span>
      </div>
      <p style={{ margin: '8px 0 0' }}>{it.summary}</p>

      <div className="facts">
        <div className="fact">
          <div className="label">Leave</div>
          <div className="v">{fmtTime(it.departMin)}</div>
        </div>
        <div className="fact">
          <div className="label">Home by</div>
          <div className="v">{fmtTime(it.returnMin)}</div>
        </div>
        <div className="fact">
          <div className="label">Driving</div>
          <div className="v">{fmtDuration(it.totalDriveMin)}</div>
        </div>
        <div className="fact">
          <div className="label">Region</div>
          <div className="v small">{regionNames.join(' · ')}</div>
        </div>
      </div>

      <ol className="timeline">
        <li>
          <div className="when">{fmtTime(it.departMin)}</div>
          <div>Leave Lebanon</div>
        </li>
        {it.stops.map((s, i) => {
          const p = places[i]
          const w = weatherFor(date, REGION_BY_ID[p.region], forecast)
          return (
            <li key={s.placeId}>
              <div className="when">
                {fmtTime(s.startMin)}
                <div className="muted small">to {fmtTime(s.endMin)}</div>
              </div>
              <div>
                {s.legMin > 0 && <div className="muted small">Drive {fmtDuration(s.legMin)}{s.startMin > s.arriveMin + 5 ? `, arrive ${fmtTime(s.arriveMin)} and wait for opening` : ''}</div>}
                <a className="stop-name" href={placeLink(p)} target="_blank" rel="noreferrer">
                  {p.name}
                </a>
                <span className="muted small">, {p.state}</span>
                <p className="desc">{p.description}</p>
                <div className="meta">
                  <span className="tag">{CATEGORY_LABEL[p.category]}</span>
                  {p.source === 'claude' && <span className="tag maple">Found by Claude</span>}
                  {p.source === 'claude' && p.open && (
                    <span className="muted small">
                      Open {fmtTime(hhmmToMin(p.open))}–{p.close ? fmtTime(hhmmToMin(p.close)) : '?'}
                    </span>
                  )}
                  {p.hike && (
                    <span className="tag gold">
                      {p.hike.miles} mi · {p.hike.gainFt.toLocaleString()} ft climb · about {fmtDuration(stopMinutes(p))}
                    </span>
                  )}
                  {w && p.setting !== 'indoor' && <span className="muted small">{weatherLine(w)}</span>}
                </div>
                {s.note && <div className="muted small">{s.note}</div>}
                {p.source === 'claude' && p.verified && (
                  <div className="muted small">
                    Checked online: {p.verified}
                    {p.url && (
                      <>
                        {' '}
                        (
                        <a href={p.url} target="_blank" rel="noreferrer">
                          source
                        </a>
                        )
                      </>
                    )}
                  </div>
                )}
              </div>
            </li>
          )
        })}
        <li>
          <div className="when">{fmtTime(it.returnMin)}</div>
          <div>
            <div className="muted small">Drive {fmtDuration(it.homeLegMin)}</div>
            Home
          </div>
        </li>
      </ol>

      <div className="lists">
        {it.reasons.length > 0 && (
          <div>
            <h3>Why this day</h3>
            <ul>{it.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
          </div>
        )}
        {it.warnings.length > 0 && (
          <div>
            <h3>Heads up</h3>
            <ul>{it.warnings.map((r) => <li key={r}>{r}</li>)}</ul>
          </div>
        )}
        {it.tips.length > 0 && (
          <div>
            <h3>Tips</h3>
            <ul>{it.tips.map((r) => <li key={r}>{r}</li>)}</ul>
          </div>
        )}
      </div>
      <p className="muted small" style={{ marginBottom: 0 }}>
        Hours and drive times are estimates. Check opening hours and road conditions before you go.
      </p>

      <div className="actions">
        <a className="btn secondary" href={mapsLink(places)} target="_blank" rel="noreferrer">
          Open route in Google Maps
        </a>
        <button className="btn" onClick={save} disabled={saved}>
          {saved ? 'Saved to your trips' : 'We did this trip'}
        </button>
      </div>
    </article>
  )
}

function readCachedForecast(): Forecast | null {
  try {
    return JSON.parse(sessionStorage.getItem(FORECAST_CACHE_KEY) ?? 'null')?.data ?? null
  } catch {
    return null
  }
}
