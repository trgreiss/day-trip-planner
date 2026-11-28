import { REGIONS } from '../data/regions'
import type { Region } from '../data/types'
import { monthOf } from './time'

export interface DayWeather {
  code: number // WMO weather code
  hi: number // °F
  lo: number
  precipProb: number // 0-100
  precipIn: number
  snowIn: number
  gustMph: number
  source: 'forecast' | 'typical'
}

/** regionId -> ISO date -> weather */
export type Forecast = Record<string, Record<string, DayWeather>>

export const FORECAST_CACHE_KEY = 'dtp.forecast.v1'
const CACHE_KEY = FORECAST_CACHE_KEY
const CACHE_MS = 60 * 60 * 1000

interface OpenMeteoDaily {
  time: string[]
  weather_code: number[]
  temperature_2m_max: number[]
  temperature_2m_min: number[]
  precipitation_probability_max: (number | null)[]
  precipitation_sum: number[]
  snowfall_sum: number[]
  wind_gusts_10m_max: number[]
}

/** One request to Open-Meteo for every region (free, no key). Cached for an hour. */
export async function fetchForecast(regions: Region[] = REGIONS): Promise<Forecast> {
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? 'null')
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.data as Forecast
  } catch {
    /* ignore bad cache */
  }
  const params = new URLSearchParams({
    latitude: regions.map((r) => r.lat).join(','),
    longitude: regions.map((r) => r.lon).join(','),
    daily: [
      'weather_code',
      'temperature_2m_max',
      'temperature_2m_min',
      'precipitation_probability_max',
      'precipitation_sum',
      'snowfall_sum',
      'wind_gusts_10m_max',
    ].join(','),
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    timezone: 'America/New_York',
    forecast_days: '16',
  })
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`)
  if (!res.ok) throw new Error(`Weather service returned ${res.status}`)
  const json = await res.json()
  const list: { daily: OpenMeteoDaily }[] = Array.isArray(json) ? json : [json]
  const data: Forecast = {}
  regions.forEach((r, i) => {
    const dly = list[i]?.daily
    if (!dly) return
    data[r.id] = {}
    dly.time.forEach((t, j) => {
      data[r.id][t] = {
        code: dly.weather_code[j],
        hi: Math.round(dly.temperature_2m_max[j]),
        lo: Math.round(dly.temperature_2m_min[j]),
        precipProb: dly.precipitation_probability_max[j] ?? 0,
        precipIn: dly.precipitation_sum[j] ?? 0,
        snowIn: dly.snowfall_sum[j] ?? 0,
        gustMph: Math.round(dly.wind_gusts_10m_max[j] ?? 0),
        source: 'forecast',
      }
    })
  })
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data }))
  } catch {
    /* storage full; skip cache */
  }
  return data
}

// Rough monthly normal highs/lows (°F) by zone, used beyond the 16-day forecast.
const NORMALS: Record<Region['zone'], [number, number][]> = {
  valley: [[28, 8], [32, 10], [42, 20], [56, 32], [69, 42], [77, 52], [82, 57], [80, 55], [72, 47], [59, 36], [46, 28], [33, 15]],
  mountain: [[25, 5], [29, 7], [38, 17], [52, 29], [65, 40], [73, 49], [78, 54], [76, 52], [68, 44], [55, 33], [42, 25], [30, 12]],
  coast: [[33, 17], [36, 20], [43, 27], [54, 36], [64, 45], [73, 54], [79, 61], [78, 60], [70, 52], [60, 41], [49, 33], [38, 23]],
  city: [[36, 22], [39, 24], [46, 31], [57, 41], [67, 50], [77, 60], [82, 66], [81, 65], [73, 58], [62, 47], [52, 38], [41, 28]],
}

export function typicalWeather(iso: string, region: Region): DayWeather {
  const [hi, lo] = NORMALS[region.zone][monthOf(iso) - 1]
  return { code: 2, hi, lo, precipProb: 35, precipIn: 0.1, snowIn: 0, gustMph: 20, source: 'typical' }
}

export function weatherFor(iso: string, region: Region, forecast: Forecast | null): DayWeather {
  return forecast?.[region.id]?.[iso] ?? typicalWeather(iso, region)
}

export function describeCode(code: number): string {
  if (code === 0) return 'Clear'
  if (code === 1) return 'Mostly clear'
  if (code === 2) return 'Partly cloudy'
  if (code === 3) return 'Overcast'
  if (code === 45 || code === 48) return 'Fog'
  if (code >= 51 && code <= 57) return 'Drizzle'
  if (code >= 61 && code <= 67) return code >= 65 ? 'Heavy rain' : 'Rain'
  if (code >= 71 && code <= 77) return code >= 75 ? 'Heavy snow' : 'Snow'
  if (code >= 80 && code <= 82) return 'Showers'
  if (code === 85 || code === 86) return 'Snow showers'
  if (code >= 95) return 'Thunderstorms'
  return 'Mixed'
}

export function isSnowCode(code: number): boolean {
  return (code >= 71 && code <= 77) || code === 85 || code === 86
}

/** 0 (miserable) to 1 (perfect) for being outside. */
export function outdoorScore(w: DayWeather): number {
  let s: number
  if (w.code >= 95) s = 0.1
  else if (w.code === 65 || w.code === 67 || w.code === 82 || w.code === 75) s = 0.15
  else if ((w.code >= 61 && w.code <= 66) || w.code === 80 || w.code === 81) s = 0.35
  else if (isSnowCode(w.code)) s = 0.45
  else if (w.code >= 51 && w.code <= 57) s = 0.5
  else if (w.code === 45 || w.code === 48) s = 0.6
  else if (w.code === 3) s = 0.75
  else if (w.code === 2) s = 0.9
  else s = 1
  if (w.source === 'forecast') s = Math.min(s, 1 - (0.55 * w.precipProb) / 100)
  if (w.hi < 10) s *= 0.6
  else if (w.hi < 25) s *= 0.85
  if (w.hi > 92) s *= 0.7
  else if (w.hi > 86) s *= 0.88
  if (w.gustMph > 45) s *= 0.75
  return Math.max(0, Math.min(1, s))
}

/** Estimated summit high, using about 3.5°F cooler per 1,000 ft above a 1,000 ft valley. */
export function summitHigh(w: DayWeather, summitFt: number): number {
  return Math.round(w.hi - Math.max(0, summitFt - 1000) * 0.0035)
}

export function weatherLine(w: DayWeather): string {
  const base = `${describeCode(w.code)}, ${w.hi}°/${w.lo}°F`
  if (w.source === 'typical') return `Typical for the season: about ${w.hi}°/${w.lo}°F`
  const rain = w.precipProb >= 20 ? `, ${w.precipProb}% chance of precipitation` : ''
  const snow = w.snowIn >= 0.5 ? `, ${w.snowIn.toFixed(1)}" snow` : ''
  return base + rain + snow
}
