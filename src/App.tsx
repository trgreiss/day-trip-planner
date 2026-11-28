import { lazy, Suspense, useEffect, useState } from 'react'
import PlanPage from './components/PlanPage'
import SettingsPage from './components/SettingsPage'
import TripsPage from './components/TripsPage'
import { loadSettings, loadTrips, saveSettings, saveTrips, type Settings, type Trip } from './lib/storage'

const MapPage = lazy(() => import('./components/MapPage'))

type Tab ='plan' | 'trips' | 'map' | 'settings'
const TABS: { id: Tab; label: string }[] = [
  { id: 'plan', label: 'Plan' },
  { id: 'trips', label: 'Trips' },
  { id: 'map', label: 'Coverage' },
  { id: 'settings', label: 'Settings' },
]

function currentTab(): Tab {
  const h = window.location.hash.replace('#', '') as Tab
  return TABS.some((t) => t.id === h) ? h : 'plan'
}

export default function App() {
  const [tab, setTab] = useState<Tab>(currentTab)
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [trips, setTrips] = useState<Trip[]>(loadTrips)

  useEffect(() => {
    const onHash = () => {
      setTab(currentTab())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => saveSettings(settings), [settings])
  useEffect(() => saveTrips(trips), [trips])

  const addTrip = (t: Trip) => setTrips((ts) => [...ts, t])
  const updateTrip = (t: Trip) => setTrips((ts) => ts.map((x) => (x.id === t.id ? t : x)))
  const deleteTrip = (id: string) => setTrips((ts) => ts.filter((x) => x.id !== id))

  return (
    <>
      <header className="app-header">
        <div className="inner">
          <div className="brand">
            <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
              <path d="M2 26 L12 10 L17 18 L21 13 L30 26 Z" fill="#dfece4" />
              <path d="M12 10 L14.5 14 L12.8 13.2 L11 14.5 Z" fill="#fff" />
              <circle cx="24" cy="7" r="3" fill="#f3c866" />
            </svg>
            New England Day Trips
          </div>
          <nav className="tabs" aria-label="Main">
            {TABS.map((t) => (
              <a key={t.id} href={`#${t.id}`} aria-current={tab === t.id ? 'page' : undefined}>
                {t.label}
              </a>
            ))}
          </nav>
        </div>
      </header>
      <main>
        {tab === 'plan' && <PlanPage settings={settings} trips={trips} onSaveTrip={addTrip} />}
        {tab === 'trips' && <TripsPage trips={trips} onAdd={addTrip} onUpdate={updateTrip} onDelete={deleteTrip} />}
        {tab === 'map' && (
          <Suspense fallback={<p className="muted">Loading map…</p>}>
            <MapPage trips={trips} />
          </Suspense>
        )}
        {tab === 'settings' && <SettingsPage settings={settings} onChange={setSettings} trips={trips} onReplaceTrips={setTrips} />}
      </main>
    </>
  )
}
