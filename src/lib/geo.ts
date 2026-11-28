import type { Place } from '../data/types'

const R_MI = 3958.8

export function haversineMi(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const toRad = (x: number) => (x * Math.PI) / 180
  const dLat = toRad(bLat - aLat)
  const dLon = toRad(bLon - aLon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2
  return 2 * R_MI * Math.asin(Math.sqrt(h))
}

/**
 * Rough drive time between two places. Straight-line distance times a winding-road factor,
 * at a speed that rises with distance (short hops are on local roads).
 * Two stops at the same spot cost nothing.
 */
export function legMinutes(a: Place, b: Place): number {
  const mi = haversineMi(a.lat, a.lon, b.lat, b.lon)
  if (mi < 0.3) return 0
  const roadMi = mi * 1.3
  const mph = roadMi < 10 ? 28 : roadMi < 30 ? 38 : 45
  return Math.round((roadMi / mph) * 60 + 4)
}
