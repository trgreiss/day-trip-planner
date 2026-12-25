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

export type Holiday = 'thanksgiving' | 'christmas' | 'new-year'

/** "The nth weekday of a month", for events that follow the calendar. */
export interface YearlyRule {
  month: number
  /** 0 = Sunday */
  weekday: number
  nth: number
  /** Days from that weekday to the first day of the event. */
  offset?: number
  /** How many days it runs. */
  length: number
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
  /** For events that follow a calendar rule. Takes precedence over `window` and `days`. */
  rule?: YearlyRule
  /** For events: dates the organizer has published, as inclusive "MM-DD" ranges by year. An empty list means it isn't held that year. Takes precedence over everything else. */
  dates?: Record<number, [string, string][]>
  /** Holidays it is known to open on, when places like it usually close (see lib/holidays.ts). */
  openHolidays?: Holiday[]
  description: string
  /** Caveats shown to the user (seasonal roads, reservations, dates vary). */
  note?: string
  url?: string
  /** 'claude' for places Claude found on the web rather than the curated list. Omitted means curated. */
  source?: 'curated' | 'claude'
  /** For Claude-found places: what was checked online (hours, dates). */
  verified?: string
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
