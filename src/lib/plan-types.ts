import type { Place } from '../data/types'

export type Focus = 'any' | 'outdoors' | 'food' | 'towns' | 'events'

export interface PlanRequest {
  date: string // ISO
  departMin: number
  focus: Focus
  /** Places, towns or areas the user wants the day built around. */
  destinations?: string[]
}

export interface ScheduledStop {
  placeId: string
  /** Snapshot of the place, so saved itineraries survive changes to the curated list. Missing on itineraries saved before schema 2. */
  place?: Place
  legMin: number // drive from the previous stop (or home)
  arriveMin: number
  startMin: number
  endMin: number
  note?: string
}

export interface Itinerary {
  id: string
  source: 'rules' | 'ai'
  title: string
  summary: string
  regionIds: string[]
  departMin: number
  returnMin: number
  homeLegMin: number
  totalDriveMin: number
  stops: ScheduledStop[]
  reasons: string[]
  warnings: string[]
  tips: string[]
  score: number
}
