import type { Place, YearlyRule } from '../data/types'
import { addDays, dayOfWeek, inWindow, parts } from './time'

const pad = (n: number) => String(n).padStart(2, '0')

/** First and last ISO date of a rule's run in a given year. */
export function ruleRange(rule: YearlyRule, year: number): [string, string] {
  const first = `${year}-${pad(rule.month)}-01`
  const nth = addDays(first, ((rule.weekday - dayOfWeek(first) + 7) % 7) + (rule.nth - 1) * 7)
  const start = addDays(nth, rule.offset ?? 0)
  return [start, addDays(start, rule.length - 1)]
}

/**
 * Is an event on that day? 'confirmed' means the organizer published these dates; 'usual' means the
 * date fits the event's usual pattern but this year's dates haven't been checked. The most specific
 * information wins: published dates, then the yearly rule, then the window and weekdays.
 */
export function eventStatus(p: Place, iso: string): 'confirmed' | 'usual' | 'off' {
  const { y } = parts(iso)
  const published = p.dates?.[y]
  if (published) return published.some((range) => inWindow(iso, range)) ? 'confirmed' : 'off'
  if (p.rule) {
    const [start, end] = ruleRange(p.rule, y)
    return iso >= start && iso <= end ? 'usual' : 'off'
  }
  if (p.window && !inWindow(iso, p.window)) return 'off'
  if (p.days && !p.days.includes(dayOfWeek(iso))) return 'off'
  return 'usual'
}
