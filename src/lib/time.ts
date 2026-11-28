// Date and time helpers. Dates are ISO "YYYY-MM-DD" strings for a day in New England;
// times of day are minutes after midnight, Eastern time.

export const TZ = 'America/New_York'

export function parts(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return { y, m, d }
}

export function monthOf(iso: string): number {
  return parts(iso).m
}

/** 0 = Sunday */
export function dayOfWeek(iso: string): number {
  const { y, m, d } = parts(iso)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

export function dayOfYear(iso: string): number {
  const { y, m, d } = parts(iso)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + 1
}

export function addDays(iso: string, n: number): string {
  const { y, m, d } = parts(iso)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

export function todayISO(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** Minutes after midnight, Eastern time, for an instant. */
export function minutesET(date: Date): number {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
  const p = f.formatToParts(date)
  const h = Number(p.find((x) => x.type === 'hour')?.value ?? 0)
  const mi = Number(p.find((x) => x.type === 'minute')?.value ?? 0)
  return h * 60 + mi
}

export function hhmmToMin(s: string): number {
  const [h, m] = s.split(':').map(Number)
  return h * 60 + m
}

export function minToHHMM(min: number): string {
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** "8:05 AM" */
export function fmtTime(min: number): string {
  const total = Math.round(min)
  const h24 = Math.floor(total / 60) % 24
  const m = total % 60
  const ampm = h24 < 12 ? 'AM' : 'PM'
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`
}

/** "2 h 15 min" */
export function fmtDuration(min: number): string {
  const total = Math.round(min)
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h === 0) return `${m} min`
  if (m === 0) return `${h} h`
  return `${h} h ${m} min`
}

export function fmtDateLong(iso: string): string {
  const { y, m, d } = parts(iso)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

/** Is the date inside a yearly "MM-DD" window? Handles windows that wrap past New Year. */
export function inWindow(iso: string, window: [string, string]): boolean {
  const md = iso.slice(5)
  const [start, end] = window
  return start <= end ? md >= start && md <= end : md >= start || md <= end
}
