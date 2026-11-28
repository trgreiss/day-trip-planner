import type { Region } from './types'

export const HOME = { name: 'Lebanon, NH', lat: 43.6423, lon: -72.2518 }

export const REGIONS: Region[] = [
  // New Hampshire
  { id: 'upper-valley', name: 'Upper Valley', state: 'NH', lat: 43.70, lon: -72.28, radiusMi: 18, zone: 'valley' },
  { id: 'sunapee', name: 'Dartmouth–Lake Sunapee', state: 'NH', lat: 43.40, lon: -72.00, radiusMi: 18, zone: 'valley' },
  { id: 'wm-west', name: 'White Mountains West (Franconia & Lincoln)', state: 'NH', lat: 44.12, lon: -71.68, radiusMi: 16, zone: 'mountain' },
  { id: 'wm-east', name: 'White Mountains East (Conway & Mt Washington)', state: 'NH', lat: 44.15, lon: -71.20, radiusMi: 18, zone: 'mountain' },
  { id: 'crawford', name: 'Crawford Notch & Bretton Woods', state: 'NH', lat: 44.22, lon: -71.43, radiusMi: 10, zone: 'mountain' },
  { id: 'north-country', name: 'Littleton & North Country', state: 'NH', lat: 44.32, lon: -71.80, radiusMi: 16, zone: 'valley' },
  { id: 'lakes', name: 'Lakes Region', state: 'NH', lat: 43.68, lon: -71.40, radiusMi: 20, zone: 'valley' },
  { id: 'monadnock', name: 'Monadnock Region', state: 'NH', lat: 42.90, lon: -72.05, radiusMi: 20, zone: 'valley' },
  { id: 'merrimack', name: 'Merrimack Valley (Concord & Manchester)', state: 'NH', lat: 43.10, lon: -71.50, radiusMi: 18, zone: 'city' },
  { id: 'nh-seacoast', name: 'NH Seacoast', state: 'NH', lat: 43.03, lon: -70.80, radiusMi: 12, zone: 'coast' },
  // Vermont
  { id: 'woodstock', name: 'Woodstock & Quechee', state: 'VT', lat: 43.63, lon: -72.50, radiusMi: 14, zone: 'valley' },
  { id: 'central-vt', name: 'Central Vermont (Montpelier & Barre)', state: 'VT', lat: 44.22, lon: -72.55, radiusMi: 16, zone: 'valley' },
  { id: 'mad-river', name: 'Mad River Valley & Camel\'s Hump', state: 'VT', lat: 44.17, lon: -72.85, radiusMi: 14, zone: 'mountain' },
  { id: 'stowe', name: 'Stowe & Mt Mansfield', state: 'VT', lat: 44.47, lon: -72.72, radiusMi: 14, zone: 'mountain' },
  { id: 'champlain', name: 'Burlington & Lake Champlain', state: 'VT', lat: 44.40, lon: -73.20, radiusMi: 20, zone: 'city' },
  { id: 'nek', name: 'Northeast Kingdom', state: 'VT', lat: 44.62, lon: -72.10, radiusMi: 24, zone: 'valley' },
  { id: 'killington', name: 'Killington & Okemo', state: 'VT', lat: 43.50, lon: -72.75, radiusMi: 16, zone: 'mountain' },
  { id: 'southern-vt', name: 'Southern Vermont (Manchester & Bennington)', state: 'VT', lat: 43.05, lon: -73.10, radiusMi: 22, zone: 'valley' },
  { id: 'windham', name: 'Brattleboro & Windham County', state: 'VT', lat: 43.00, lon: -72.62, radiusMi: 18, zone: 'valley' },
  { id: 'addison', name: 'Middlebury & Champlain Valley', state: 'VT', lat: 44.02, lon: -73.20, radiusMi: 16, zone: 'valley' },
  // Maine
  { id: 'me-south-coast', name: 'Southern Maine Coast', state: 'ME', lat: 43.28, lon: -70.60, radiusMi: 18, zone: 'coast' },
  { id: 'portland', name: 'Portland & Casco Bay', state: 'ME', lat: 43.70, lon: -70.25, radiusMi: 14, zone: 'coast' },
  { id: 'me-west', name: 'Western Maine (Bethel & Lakes)', state: 'ME', lat: 44.25, lon: -70.80, radiusMi: 24, zone: 'mountain' },
  // Massachusetts
  { id: 'boston', name: 'Boston & Concord', state: 'MA', lat: 42.40, lon: -71.20, radiusMi: 16, zone: 'city' },
  { id: 'north-shore', name: 'North Shore & Cape Ann', state: 'MA', lat: 42.65, lon: -70.80, radiusMi: 16, zone: 'coast' },
  { id: 'pioneer-valley', name: 'Pioneer Valley', state: 'MA', lat: 42.40, lon: -72.60, radiusMi: 18, zone: 'valley' },
  { id: 'berkshires', name: 'The Berkshires', state: 'MA', lat: 42.45, lon: -73.20, radiusMi: 22, zone: 'mountain' },
  { id: 'central-ma', name: 'Central Massachusetts', state: 'MA', lat: 42.30, lon: -71.95, radiusMi: 18, zone: 'valley' },
  // Connecticut & Rhode Island (edge of day-trip range)
  { id: 'hartford', name: 'Hartford Area', state: 'CT', lat: 41.77, lon: -72.68, radiusMi: 12, zone: 'city' },
  { id: 'providence', name: 'Providence', state: 'RI', lat: 41.82, lon: -71.41, radiusMi: 10, zone: 'city' },
]

export const REGION_BY_ID: Record<string, Region> = Object.fromEntries(REGIONS.map((r) => [r.id, r]))

/** Region ids are stored in saved trips, so they are permanent. Map retired ids here. */
export const REGION_ID_ALIASES: Record<string, string> = {}

export function resolveRegionId(id: string): string | null {
  const current = REGION_ID_ALIASES[id] ?? id
  return REGION_BY_ID[current] ? current : null
}
