export type StateCode = 'NH' | 'VT' | 'ME' | 'MA' | 'CT' | 'RI'

export type Category =
  | 'hike'
  | 'scenic' // drives, notches, overlooks, covered bridges
  | 'coast' // beaches, lighthouses, coastal walks
  | 'town'
  | 'museum'
  | 'historic'
  | 'farm' // farm stands, orchards, markets, honey
  | 'maple'
  | 'cheese'
  | 'seafood'
  | 'restaurant'
  | 'brewery' // breweries, cideries, wineries
  | 'winter' // nordic centers, snowshoe, skating
  | 'event'

export type Setting = 'outdoor' | 'indoor' | 'mixed'

export interface Hike {
  miles: number // round trip
  gainFt: number
  summitFt?: number
  difficulty: 'easy' | 'moderate' | 'strenuous'
  aboveTreeline?: boolean
}

export interface Place {
  id: string
  name: string
  state: StateCode
  region: string // Region.id
  lat: number
  lon: number
  /** Typical one-way drive from Lebanon, NH, in minutes (no traffic). */
  driveMin: number
  category: Category
  tags: string[]
  setting: Setting
  /** Months it is open or worth visiting (1-12). Omit for year-round. */
  months?: number[]
  /** Days open, 0 = Sunday. Omit for every day. */
  days?: number[]
  /** Typical hours, "HH:MM" 24h. Omit for dawn-to-dusk / always accessible. */
  open?: string
  close?: string
  /** Typical time spent, in minutes. */
  durationMin: number
  hike?: Hike
  /** For events: inclusive date window "MM-DD" that repeats yearly. */
  window?: [string, string]
  description: string
  /** Caveats shown to the user (seasonal roads, reservations, dates vary). */
  note?: string
  url?: string
}

export interface Region {
  id: string
  name: string
  state: StateCode
  lat: number
  lon: number
  /** Rough radius in miles, used to draw the coverage map. */
  radiusMi: number
  zone: 'valley' | 'mountain' | 'coast' | 'city'
}
