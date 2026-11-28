import 'leaflet/dist/leaflet.css'
import { Circle, CircleMarker, MapContainer, TileLayer, Tooltip } from 'react-leaflet'
import { PLACES, PLACE_BY_ID } from '../data/places'
import { HOME, REGIONS } from '../data/regions'
import type { StateCode } from '../data/types'
import { buildHistory } from '../lib/scoring'
import type { Trip } from '../lib/storage'

const STATE_NAMES: Record<StateCode, string> = { NH: 'New Hampshire', VT: 'Vermont', ME: 'Maine', MA: 'Massachusetts', CT: 'Connecticut', RI: 'Rhode Island' }

export default function MapPage({ trips }: { trips: Trip[] }) {
  const h = buildHistory(trips)
  const visitedRegions = REGIONS.filter((r) => h.regionVisits[r.id])
  const visitedPlaces = [...h.visitedPlaces].map((id) => PLACE_BY_ID[id]).filter(Boolean)
  const foundPlaces = [...new Map(trips.flatMap((t) => t.foundPlaces).map((p) => [p.id, p])).values()]
  const states = Object.keys(STATE_NAMES) as StateCode[]
  const toExplore = REGIONS.filter((r) => !h.regionVisits[r.id])

  return (
    <div className="stack">
      <h1>How much of New England you've seen</h1>
      <div className="row" style={{ gap: 24 }}>
        <div>
          <div className="big">
            {visitedRegions.length}/{REGIONS.length}
          </div>
          <div className="muted small">regions</div>
        </div>
        <div>
          <div className="big">
            {visitedPlaces.length}/{PLACES.length}
          </div>
          <div className="muted small">places from the list</div>
        </div>
        {foundPlaces.length > 0 && (
          <div>
            <div className="big">{foundPlaces.length}</div>
            <div className="muted small">places Claude found</div>
          </div>
        )}
        <div>
          <div className="big">{trips.length}</div>
          <div className="muted small">trips logged</div>
        </div>
      </div>

      <div className="map">
        <MapContainer center={[43.4, -71.8]} zoom={7} scrollWheelZoom={false} style={{ height: '100%', width: '100%' }}>
          <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
          {REGIONS.map((r) => {
            const n = h.regionVisits[r.id] ?? 0
            return (
              <Circle
                key={r.id}
                center={[r.lat, r.lon]}
                radius={r.radiusMi * 1609}
                pathOptions={{ color: n ? '#1f4d3a' : '#8a8f8a', weight: 1.5, fillColor: n ? '#2f6b52' : '#b9bdb8', fillOpacity: n ? 0.35 : 0.12, dashArray: n ? undefined : '4 4' }}
              >
                <Tooltip>
                  <b>{r.name}</b>
                  <br />
                  {n ? `${n} trip${n > 1 ? 's' : ''}` : 'Not yet visited'}
                </Tooltip>
              </Circle>
            )
          })}
          {visitedPlaces.map((p) => (
            <CircleMarker key={p.id} center={[p.lat, p.lon]} radius={5} pathOptions={{ color: '#fff', weight: 1.5, fillColor: '#a8432b', fillOpacity: 1 }}>
              <Tooltip>{p.name}</Tooltip>
            </CircleMarker>
          ))}
          {foundPlaces.map((p) => (
            <CircleMarker key={p.id} center={[p.lat, p.lon]} radius={5} pathOptions={{ color: '#fff', weight: 1.5, fillColor: '#b7862c', fillOpacity: 1 }}>
              <Tooltip>{p.name} (found by Claude)</Tooltip>
            </CircleMarker>
          ))}
          <CircleMarker center={[HOME.lat, HOME.lon]} radius={7} pathOptions={{ color: '#fff', weight: 2, fillColor: '#b7862c', fillOpacity: 1 }}>
            <Tooltip permanent direction="right">
              Home
            </Tooltip>
          </CircleMarker>
        </MapContainer>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Green circles are regions you've visited. Red dots are places from the list you've been to; gold dots are places Claude found.
      </p>

      <section className="card">
        <h2 style={{ marginBottom: 12 }}>By state</h2>
        <div className="states">
          {states.map((s) => {
            const all = REGIONS.filter((r) => r.state === s)
            const done = all.filter((r) => h.regionVisits[r.id]).length
            return (
              <div key={s}>
                <div className="small">
                  <b>{STATE_NAMES[s]}</b> <span className="muted">{done}/{all.length}</span>
                </div>
                <div className="progress" role="img" aria-label={`${done} of ${all.length} regions`}>
                  <span style={{ width: `${(done / all.length) * 100}%` }} />
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {toExplore.length > 0 && (
        <section className="card">
          <h2 style={{ marginBottom: 8 }}>Still to explore</h2>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {toExplore.map((r) => {
              const highlights = PLACES.filter((p) => p.region === r.id && p.category !== 'event').slice(0, 3).map((p) => p.name)
              return (
                <li key={r.id} style={{ marginTop: 4 }}>
                  <b>{r.name}</b> <span className="muted small">({r.state}): {highlights.join(', ')}</span>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
