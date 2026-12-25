import { describe, expect, it } from 'vitest'
import { PLACE_BY_ID } from '../data/places'
import { eventStatus, ruleRange } from './event-dates'
import { closedForHoliday, holidayNote, holidayOn } from './holidays'
import { buildContext, planWithRules } from './planner'
import { buildHistory, FOOD, isAvailable } from './scoring'
import type { Focus } from './plan-types'

const status = (id: string, iso: string) => eventStatus(PLACE_BY_ID[id], iso)
const plan = (date: string, focus: Focus = 'any') => planWithRules(buildContext({ date, departMin: 480, focus }, null, buildHistory([]), null))
const stopIds = (date: string, focus?: Focus) => plan(date, focus).flatMap((p) => p.stops.map((s) => s.placeId))

describe('event dates', () => {
  it('works out calendar rules, matching dates the organizers published', () => {
    const range = (id: string, y: number) => ruleRange(PLACE_BY_ID[id].rule!, y)
    expect(range('woodstock-wassail', 2025)).toEqual(['2025-12-12', '2025-12-14'])
    expect(range('woodstock-wassail', 2026)).toEqual(['2026-12-11', '2026-12-13'])
    expect(range('big-e', 2025)).toEqual(['2025-09-12', '2025-09-28'])
    expect(range('big-e', 2026)).toEqual(['2026-09-18', '2026-10-04'])
    expect(range('christmas-prelude', 2026)).toEqual(['2026-12-03', '2026-12-13'])
    expect(range('christmas-prelude', 2027)).toEqual(['2027-12-02', '2027-12-12'])
    expect(range('quechee-balloon', 2027)).toEqual(['2027-06-18', '2027-06-20'])
  })

  it('goes by published dates when there are some', () => {
    expect(status('craftsmens-fair', '2027-08-06')).toBe('off')
    expect(status('craftsmens-fair', '2027-08-15')).toBe('confirmed')
    expect(status('meredith-derby', '2027-02-13')).toBe('confirmed')
    expect(status('meredith-derby', '2027-02-07')).toBe('off') // a Sunday in the usual window
  })

  it('treats a year with an empty list as not held', () => {
    expect(status('stowe-carnival', '2027-01-23')).toBe('off')
    expect(status('stowe-carnival', '2028-01-22')).toBe('usual')
  })

  it('keeps weekend events off weekdays', () => {
    expect(status('woodstock-wassail', '2026-12-08')).toBe('off')
    expect(status('dartmouth-winter-carnival', '2027-02-09')).toBe('off')
    expect(status('dartmouth-winter-carnival', '2027-02-06')).toBe('usual')
    expect(status('candlelight-stroll', '2026-12-08')).toBe('off')
    expect(status('candlelight-stroll', '2026-12-19')).toBe('usual')
  })

  it('leaves them out of weekday plans', () => {
    expect(stopIds('2026-12-08')).not.toContain('woodstock-wassail')
    expect(stopIds('2026-12-08')).not.toContain('candlelight-stroll')
    expect(stopIds('2027-02-09', 'events')).not.toContain('dartmouth-winter-carnival')
  })

  it('says whether the dates are confirmed', () => {
    const reasons = (date: string, id: string) => buildContext({ date, departMin: 480, focus: 'any' }, null, buildHistory([]), null).scores.get(id)?.reasons
    expect(reasons('2027-02-13', 'meredith-derby')).toContain('Happening on this date')
    expect(reasons('2027-02-06', 'dartmouth-winter-carnival')).toContain("Usually held around this date; check this year's dates")
  })
})

describe('holidays', () => {
  it('knows the dates', () => {
    expect(holidayOn('2026-11-26')).toBe('thanksgiving')
    expect(holidayOn('2027-11-25')).toBe('thanksgiving')
    expect(holidayOn('2027-11-18')).toBeNull()
    expect(holidayOn('2026-12-25')).toBe('christmas')
    expect(holidayOn('2027-01-01')).toBe('new-year')
    expect(holidayNote('2026-12-24')).toContain('Christmas Eve')
    expect(holidayNote('2026-12-23')).toBeNull()
  })

  it('closes museums on all three, and restaurants on Thanksgiving and Christmas', () => {
    for (const d of ['2026-11-26', '2026-12-25', '2027-01-01']) expect(isAvailable(PLACE_BY_ID['vins'], d), d).toBe(false)
    expect(isAvailable(PLACE_BY_ID['simon-pearce'], '2026-12-25')).toBe(false)
    expect(isAvailable(PLACE_BY_ID['simon-pearce'], '2027-01-01')).toBe(true)
    expect(isAvailable(PLACE_BY_ID['vins'], '2026-12-26')).toBe(true)
  })

  it('leaves outdoor sites and known exceptions open', () => {
    expect(closedForHoliday(PLACE_BY_ID['harrisville'], '2026-12-25')).toBe(false)
    expect(closedForHoliday(PLACE_BY_ID['billings-farm'], '2026-12-25')).toBe(true)
    expect(closedForHoliday(PLACE_BY_ID['billings-farm'], '2027-01-01')).toBe(false)
  })

  it('still finds three days out on each holiday, with nowhere that is closed', () => {
    for (const date of ['2026-11-26', '2026-12-25', '2027-01-01']) {
      for (const focus of ['any', 'outdoors', 'food', 'towns', 'events'] as const) {
        const plans = plan(date, focus)
        expect(plans, `${date} ${focus}`).toHaveLength(3)
        for (const s of plans.flatMap((p) => p.stops)) {
          expect(closedForHoliday(PLACE_BY_ID[s.placeId], date), `${date} ${s.placeId}`).toBe(false)
          if (date !== '2027-01-01') expect(FOOD).not.toContain(PLACE_BY_ID[s.placeId].category)
        }
      }
    }
  })
})
