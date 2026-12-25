import type { Category, Holiday, Place } from '../data/types'
import { ruleRange } from './event-dates'
import { parts } from './time'

/** The holidays when much of New England shuts for the day. */
export function holidayOn(iso: string): Holiday | null {
  const md = iso.slice(5)
  if (md === '12-25') return 'christmas'
  if (md === '01-01') return 'new-year'
  // The fourth Thursday of November.
  if (iso === ruleRange({ month: 11, weekday: 4, nth: 4, length: 1 }, parts(iso).y)[0]) return 'thanksgiving'
  return null
}

const SIGHTS: Category[] = ['museum', 'historic']
const FOOD_AND_SHOPS: Category[] = ['farm', 'maple', 'cheese', 'seafood', 'restaurant', 'brewery']

/**
 * Closed for a holiday? Museums and staffed historic sites close on all three; restaurants, farm
 * stands and shops on Thanksgiving and Christmas. Outdoor historic sites with no set hours (a
 * village, a cemetery) stay open. `openHolidays` lists a place's confirmed exceptions.
 */
export function closedForHoliday(p: Place, iso: string): boolean {
  const h = holidayOn(iso)
  if (!h || p.openHolidays?.includes(h)) return false
  if (SIGHTS.includes(p.category)) return p.setting !== 'outdoor' || !!p.open
  return h !== 'new-year' && FOOD_AND_SHOPS.includes(p.category)
}

/** What to tell the user (and Claude) about hours on or right before a holiday, or null. */
export function holidayNote(iso: string): string | null {
  switch (holidayOn(iso)) {
    case 'thanksgiving':
      return "It's Thanksgiving. Most museums, shops and restaurants are closed, so pack food and check anything you're counting on."
    case 'christmas':
      return "It's Christmas Day. Most museums, shops and restaurants are closed, so pack food and check anything you're counting on."
    case 'new-year':
      return "It's New Year's Day. Most museums are closed, and restaurants and shops may have short hours, so check before you go."
  }
  const md = iso.slice(5)
  if (md === '12-24') return "It's Christmas Eve. Many places close early or all day, so check hours before you go."
  if (md === '12-31') return "It's New Year's Eve. Many places close early, so check hours before you go."
  return null
}
