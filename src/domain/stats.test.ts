import { describe, expect, it } from 'vitest'
import { averageConsumption, estimateTank, findDoubtfulReadings, litersPerDay, monthlySpend, nextRefuelDate, summarize, tankLegs } from './stats'
import { applyOps, emptyDoc, type Refuel } from './types'

let iNext = 0
const refuel = (date: string, total: number, liters: number, oExtra: Partial<Refuel> = {}): Refuel => ({
  id: `r${++iNext}`, date, total, liters, price: Math.round((total / liters) * 1000) / 1000, odometer: null,
  full: false, station: '', tripConsumption: null, notes: '', updatedAt: '2026-01-01T00:00:00.000Z', ...oExtra,
})

/* Made-up log: the first reading was written on the wrong refuel */
const aLog = [
  refuel('2025-11-16', 40, 25, { id: 'wrong', odometer: 3100 }),
  refuel('2026-01-26', 36, 23), refuel('2026-04-03', 30, 21), refuel('2026-05-09', 38, 25),
  refuel('2026-07-05', 35, 24), refuel('2026-07-29', 31, 19), refuel('2026-08-12', 43, 26, { full: true }),
  refuel('2026-08-30', 32, 18, { full: true }), refuel('2026-09-04', 55, 28, { full: true }),
  refuel('2026-09-19', 28, 15, { full: true }), refuel('2026-11-24', 33, 23, { id: 'dec-a', full: true, odometer: 5260 }),
  refuel('2026-12-14', 24.5, 18, { id: 'dec-b', full: true, odometer: 5620, tripConsumption: 4.9 }),
]

describe('odometer checks', () => {
  it('sets apart the reading that does not match the litres', () => {
    expect([...findDoubtfulReadings(aLog, 36)]).toEqual(['wrong'])
  })
  it('sets apart a reading that goes backwards', () => {
    const aBad = [
      refuel('2026-01-01', 30, 20, { full: true, odometer: 1000 }), refuel('2026-01-20', 30, 20, { full: true, odometer: 1400 }),
      refuel('2026-02-10', 30, 20, { id: 'typo', full: true, odometer: 180 }), refuel('2026-03-01', 30, 20, { full: true, odometer: 2200 }),
    ]
    expect([...findDoubtfulReadings(aBad, 36)]).toEqual(['typo'])
  })
  it('trusts partial refuels', () => {
    const aFine = [
      refuel('2026-01-01', 30, 20, { full: true, odometer: 1000 }), refuel('2026-01-10', 15, 10, { odometer: 1390 }),
      refuel('2026-01-20', 15, 10, { full: true, odometer: 1405 }),
    ]
    expect(findDoubtfulReadings(aFine, 36).size).toBe(0)
  })
})

describe('consumption', () => {
  it('measures only between full tanks, adding the partial ones in between', () => {
    const aLegs = tankLegs([
      refuel('2026-07-14', 36, 24, { full: true, odometer: 20000 }), refuel('2026-08-04', 20, 10),
      refuel('2026-08-07', 31, 20, { full: true, odometer: 20600 }),
    ], 36)
    expect(aLegs).toHaveLength(1)
    expect(aLegs[0].consumption).toBeCloseTo(5, 2)
  })
  it('gives the real figure of the last tank', () => {
    expect(averageConsumption(tankLegs(aLog, 36))).toBeCloseTo(5, 5)
  })
  it('compares with the car computer', () => {
    expect(summarize(aLog, aLog, 36, '2026-12-16').computerBias).toBeCloseTo(-2, 5)
  })
})

describe('tank estimate', () => {
  const oSettings = { ...emptyDoc().settings, tankLiters: 36 }
  it('starts full and goes down with the days', () => {
    const fPerDay = litersPerDay(aLog) as number
    expect(fPerDay).toBeCloseTo((28 + 15 + 23 + 18) / 106, 3)
    const oToday = estimateTank(aLog, oSettings, '2026-12-16')!
    expect(oToday.liters).toBeCloseTo(36 - 2 * fPerDay, 5)
    expect(oToday.rangeKm).toBeCloseTo((oToday.liters / 5) * 100, 5)
    expect(estimateTank(aLog, oSettings, '2027-05-23')!.liters).toBe(0)
    expect(nextRefuelDate(aLog, oSettings, '2026-12-16')! > '2026-12-22').toBe(true)
  })
  it('says nothing without a full tank to start from', () => {
    expect(estimateTank([refuel('2026-01-01', 30, 20), refuel('2026-02-01', 30, 20)], oSettings, '2026-02-02')).toBeNull()
  })
})

it('keeps the empty months in the monthly spend', () => {
  const aMonths = monthlySpend(aLog, '2026-12-16')
  expect(aMonths).toHaveLength(14)
  expect(aMonths.find((oMonth) => oMonth.month === '2026-10')).toMatchObject({ total: 0, count: 0 })
})

describe('changes from two devices', () => {
  it('keeps the newest copy whatever the order', () => {
    const oOld = refuel('2026-01-01', 30, 20, { id: 'same', updatedAt: '2026-01-01T10:00:00.000Z' })
    const oNew = { ...oOld, total: 31, updatedAt: '2026-01-01T11:00:00.000Z' }
    const oDoc = applyOps(emptyDoc(), [{ kind: 'upsert', refuel: oNew }, { kind: 'upsert', refuel: oOld }])
    expect(oDoc.refuels).toEqual([oNew])
  })
  it('does not bring back a deleted record, unless it was restored later', () => {
    const oRecord = refuel('2026-01-01', 30, 20, { id: 'gone', updatedAt: '2026-01-01T10:00:00.000Z' })
    const oDeleted = applyOps(emptyDoc(), [{ kind: 'upsert', refuel: oRecord }, { kind: 'delete', id: 'gone', at: '2026-01-02T00:00:00.000Z' }])
    expect(applyOps(oDeleted, [{ kind: 'upsert', refuel: oRecord }]).refuels).toHaveLength(0)
    expect(applyOps(oDeleted, [{ kind: 'upsert', refuel: { ...oRecord, updatedAt: '2026-01-03T00:00:00.000Z' } }]).refuels).toHaveLength(1)
  })
})
