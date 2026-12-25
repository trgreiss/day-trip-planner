import { useRef, useState } from 'react'
import { normalizePlanSets, type PlanSet } from '../lib/plan-history'
import { exportData, MODELS, parseImport, type Settings, type Trip } from '../lib/storage'

interface Props {
  settings: Settings
  onChange: (s: Settings) => void
  trips: Trip[]
  onReplaceTrips: (t: Trip[]) => void
  planSets: PlanSet[]
  onReplacePlanSets: (p: PlanSet[]) => void
}

const REACH = [
  { v: null, label: 'Automatic (by daylight: 2 h in winter, 3 h in summer)' },
  { v: 90, label: '1½ hours' },
  { v: 120, label: '2 hours' },
  { v: 150, label: '2½ hours' },
  { v: 180, label: '3 hours' },
]

export default function SettingsPage({ settings, onChange, trips, onReplaceTrips, planSets, onReplacePlanSets }: Props) {
  const [showKey, setShowKey] = useState(false)
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v })

  function download() {
    const blob = new Blob([exportData(trips, settings, planSets)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `day-trips-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function restore(file: File) {
    try {
      const { trips: imported, settings: s, plans } = parseImport(await file.text())
      const existing = new Set(trips.map((t) => t.id))
      const merged = [...trips, ...imported.filter((t) => !existing.has(t.id))]
      onReplaceTrips(merged)
      const havePlans = new Set(planSets.map((p) => p.id))
      const newPlans = normalizePlanSets(plans).filter((p) => !havePlans.has(p.id))
      if (newPlans.length) onReplacePlanSets(normalizePlanSets([...planSets, ...newPlans]))
      if (s) onChange({ ...settings, ...s, apiKey: settings.apiKey })
      setMsg({ text: `Imported ${merged.length - trips.length} trips${newPlans.length ? ` and ${newPlans.length} saved plans` : ''}.` })
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'That file could not be read.', error: true })
    }
  }

  return (
    <div className="stack">
      <h1>Settings</h1>

      <section className="card stack">
        <h2>AI planner</h2>
        <p className="muted small" style={{ margin: 0 }}>
          With an Anthropic API key, Claude plans each day's itineraries. It starts from the app's list of places, and searches the web for others and to check hours and event dates. Without one, the built-in rules plan the days. The key is stored only in this browser and is sent only to Anthropic. Create a key in the{' '}
          <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">
            Anthropic Console
          </a>{' '}
          and set a low monthly spend limit on it. Each plan costs a few cents.
        </p>
        <label className="row" style={{ alignItems: 'center' }}>
          <input type="checkbox" checked={settings.useAI} onChange={(e) => set('useAI', e.target.checked)} />
          Use Claude to plan trips
        </label>
        <div className="field">
          <label htmlFor="key">Anthropic API key</label>
          <div className="row">
            <input id="key" style={{ flex: 1, minWidth: 220 }} type={showKey ? 'text' : 'password'} autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={settings.apiKey} onChange={(e) => set('apiKey', e.target.value.trim())} />
            <button className="btn secondary small" onClick={() => setShowKey((s) => !s)}>
              {showKey ? 'Hide' : 'Show'}
            </button>
            {settings.apiKey && (
              <button className="btn danger small" onClick={() => set('apiKey', '')}>
                Remove key
              </button>
            )}
          </div>
        </div>
        <div className="field">
          <label htmlFor="model">Model</label>
          <select id="model" value={settings.model} onChange={(e) => set('model', e.target.value)}>
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="card stack">
        <h2>Trip defaults</h2>
        <div className="row">
          <div className="field">
            <label htmlFor="dep">Usual departure</label>
            <input id="dep" type="time" step={900} value={settings.departTime} onChange={(e) => e.target.value && set('departTime', e.target.value)} />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 240 }}>
            <label htmlFor="reach">Farthest one-way drive</label>
            <select id="reach" value={settings.maxOneWayOverride ?? ''} onChange={(e) => set('maxOneWayOverride', e.target.value ? Number(e.target.value) : null)}>
              {REACH.map((r) => (
                <option key={r.label} value={r.v ?? ''}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Whatever you pick, a day never has more than 6 hours of driving in total, and you're always home the same night.
        </p>
      </section>

      <section className="card stack">
        <h2>Your data</h2>
        <p className="muted small" style={{ margin: 0 }}>
          Trips are saved in this browser only. Download a backup now and then, especially before clearing your browser data. Backups never include your API key.
        </p>
        <div className="actions" style={{ marginTop: 0 }}>
          <button className="btn secondary" onClick={download}>
            Download backup
          </button>
          <button className="btn secondary" onClick={() => fileRef.current?.click()}>
            Import backup
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} />
          <button
            className="btn danger"
            onClick={() => {
              if (confirm(`Delete all ${trips.length} saved trips from this browser? This can't be undone unless you have a backup.`)) onReplaceTrips([])
            }}
          >
            Delete all trips
          </button>
        </div>
        {msg && <div className={msg.error ? 'notice error' : 'notice'}>{msg.text}</div>}
      </section>
    </div>
  )
}
