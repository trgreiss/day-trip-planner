import type { Place } from '../data/types'
import { MAX_TOTAL_DRIVE_MIN, type Daylight } from './daylight'
import { legMinutes } from './geo'
import type { ScheduledStop } from './plan-types'
import { stopMinutes } from './scoring'
import { fmtTime, hhmmToMin } from './time'

export interface Schedule {
  stops: ScheduledStop[]
  homeLegMin: number
  totalDriveMin: number
  departMin: number
  returnMin: number
  waitMin: number
  feasible: boolean
  problems: string[]
}

export const LATEST_RETURN = 23 * 60

/** Lay out a day for stops in the given order. */
export function schedule(order: Place[], departMin: number, daylight: Daylight): Schedule {
  const stops: ScheduledStop[] = []
  const problems: string[] = []
  let t = departMin
  let drive = 0
  let wait = 0
  let prev: Place | null = null

  for (const p of order) {
    const leg = prev ? legMinutes(prev, p) : p.driveMin
    drive += leg
    const arrive = t + leg
    let start = arrive
    // Events without listed hours are assumed to run roughly 9 to 5.
    const open = p.open ? hhmmToMin(p.open) : p.category === 'event' ? 540 : null
    const close = p.close ? hhmmToMin(p.close) : p.category === 'event' && !p.open ? 1020 : null
    if (open !== null && arrive < open) {
      wait += open - arrive
      start = open
    }
    let end = start + stopMinutes(p)
    let note: string | undefined
    if (close !== null) {
      if (start > close - 30) problems.push(`${p.name} closes at ${fmtTime(close)}`)
      else if (end > close) {
        end = close
        note = `Shortened: it closes at ${fmtTime(close)}`
      }
    }
    const evening = p.category === 'event' && (p.tags.includes('evening') || (open !== null && open >= 16 * 60))
    if (p.setting === 'outdoor' && !evening) {
      if (p.category === 'hike') {
        // A wider margin in the cold months, when dark comes fast and mistakes cost more.
        const margin = daylight.hours < 11 ? 45 : 15
        if (end > daylight.sunset - margin) problems.push(`${p.name} would end too close to dark (sunset ${fmtTime(daylight.sunset)})`)
        if (start < daylight.sunrise - 15) problems.push(`${p.name} would start before first light (sunrise ${fmtTime(daylight.sunrise)})`)
      } else if (start > daylight.sunset - 20) {
        problems.push(`${p.name} would be after sunset`)
      } else if (end > daylight.dusk) {
        end = daylight.dusk
        note = 'Cut short at dusk'
      }
    }
    stops.push({ placeId: p.id, place: p, legMin: leg, arriveMin: arrive, startMin: start, endMin: end, note })
    t = end
    prev = p
  }

  const homeLegMin = prev ? prev.driveMin : 0
  drive += homeLegMin
  const returnMin = t + homeLegMin
  if (drive > MAX_TOTAL_DRIVE_MIN) problems.push(`More than 6 hours of driving (${Math.round(drive / 60 * 10) / 10} h)`)
  if (returnMin > LATEST_RETURN) problems.push(`Home too late (${fmtTime(returnMin)})`)
  if (wait > 75) problems.push('Too much waiting for places to open')

  return { stops, homeLegMin, totalDriveMin: drive, departMin, returnMin, waitMin: wait, feasible: problems.length === 0, problems }
}

export function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items]
  const out: T[][] = []
  items.forEach((x, i) => {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)]
    for (const p of permutations(rest)) out.push([x, ...p])
  })
  return out
}
