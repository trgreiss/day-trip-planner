import { describe, expect, it } from 'vitest'
import { addPlanSet, inputKey, MAX_SAVED_PLANS, normalizePlanSets, parseDestinations, type PlanSet } from './plan-history'
import { buildContext, planWithRules } from './planner'
import { buildHistory } from './scoring'
import { exportData, parseImport, DEFAULT_SETTINGS } from './storage'

function makeSet(id: string, createdAt: string, date = '2026-12-12'): PlanSet {
  const ctx = buildContext({ date, departMin: 480, focus: 'any' }, null, buildHistory([]), null)
  return { id, createdAt, input: { date, depart: '08:00', focus: 'any', destinations: [] }, itineraries: planWithRules(ctx), notices: [{ text: 'hello' }], model: 'claude-sonnet-5-5', searches: 7 }
}

describe('saved plans', () => {
  it('parses the destinations box', () => {
    expect(parseDestinations(' Stowe,  Ben & Jerry\'s ;Portland\nStowe, ,x')).toEqual(['Stowe', "Ben & Jerry's", 'Portland'])
  })

  it('treats the same request as the same, regardless of destination order or case', () => {
    const a = { date: '2026-12-12', depart: '08:00', focus: 'any' as const, destinations: ['Stowe', 'Portland'] }
    expect(inputKey(a)).toBe(inputKey({ ...a, destinations: ['portland', 'STOWE'] }))
    expect(inputKey(a)).not.toBe(inputKey({ ...a, depart: '07:00' }))
  })

  it('keeps the newest plans first, replaces by id, and caps the list', () => {
    let list: PlanSet[] = []
    for (let i = 0; i < MAX_SAVED_PLANS + 5; i++) list = addPlanSet(list, { ...makeSet(`p${i}`, new Date(2026, 10, 1, 0, i).toISOString()) })
    expect(list).toHaveLength(MAX_SAVED_PLANS)
    expect(list[0].id).toBe(`p${MAX_SAVED_PLANS + 4}`)
    list = addPlanSet(list, makeSet('p20', new Date().toISOString()))
    expect(list.filter((p) => p.id === 'p20')).toHaveLength(1)
    expect(list[0].id).toBe('p20')
  })

  it('round-trips through storage with itineraries intact', () => {
    const set = makeSet('a', '2026-11-28T15:00:00.000Z')
    const back = normalizePlanSets(JSON.parse(JSON.stringify([set])))[0]
    expect(back).toEqual(set)
    expect(back.itineraries[0].stops[0].place?.name).toBeTruthy()
  })

  it('survives damaged records and fills defaults for fields added later', () => {
    const list = normalizePlanSets([null, { input: { date: '2026-12-12' } }, { id: 'x' }, 'nope'])
    expect(list).toHaveLength(1)
    expect(list[0].input).toEqual({ date: '2026-12-12', depart: '08:00', focus: 'any', destinations: [] })
    expect(list[0].itineraries).toEqual([])
  })

  it('includes plans in backups, and older backups without plans still import', () => {
    const set = makeSet('a', '2026-11-28T15:00:00.000Z')
    const backup = parseImport(exportData([], DEFAULT_SETTINGS, [set]))
    expect(normalizePlanSets(backup.plans)[0].id).toBe('a')
    const old = parseImport(JSON.stringify({ app: 'day-trip-planner', version: 1, trips: [] }))
    expect(old.plans).toEqual([])
  })
})
