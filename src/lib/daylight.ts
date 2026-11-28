import * as SunCalc from 'suncalc'
import { minutesET, parts } from './time'

export interface Daylight {
  sunrise: number // minutes after midnight, ET
  sunset: number
  dusk: number // end of civil twilight
  hours: number
}

export function getDaylight(iso: string, lat: number, lon: number): Daylight {
  const { y, m, d } = parts(iso)
  // 17:00 UTC is around midday in New England all year.
  const t = SunCalc.getTimes(new Date(Date.UTC(y, m - 1, d, 17)), lat, lon)
  // The sun always rises and sets at New England latitudes; the fallbacks are only for the types.
  const sunrise = t.sunrise ? minutesET(t.sunrise) : 6 * 60
  const sunset = t.sunset ? minutesET(t.sunset) : 18 * 60
  const dusk = t.dusk ? minutesET(t.dusk) : sunset + 30
  return { sunrise, sunset, dusk, hours: (sunset - sunrise) / 60 }
}

/**
 * How far one way the planner will reach, given daylight: about 2 hours in December,
 * up to 3 hours once days pass about 13 hours. Total driving is separately capped at 6 hours.
 */
export function maxOneWayMinutes(daylightHours: number, override?: number | null): number {
  if (override) return Math.min(override, 180)
  const auto = 120 + (daylightHours - 9) * 15
  return Math.round(Math.max(120, Math.min(180, auto)) / 5) * 5
}

export const MAX_TOTAL_DRIVE_MIN = 360
