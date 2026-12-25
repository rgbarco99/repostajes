/* Every figure on screen comes from here. Pure functions over the list of refuels. */

import { DAY_MS, daysBetween, parseDay, toDayString } from './format'
import type { Refuel, Settings } from './types'

const FALLBACK_CONSUMPTION = 5
/* How far from the car's usual consumption two odometer readings may point before one is doubted */
const LOWEST_FACTOR = 0.55
const HIGHEST_FACTOR = 1.6

/** Distance between two full tanks: the only way to know what the car really burns. */
export interface TankLeg {
  refuelId: string // the refuel that closes it
  date: string
  km: number
  liters: number
  cost: number
  consumption: number // L/100km
  tripConsumption: number | null
}

export interface TankEstimate {
  liters: number
  ratio: number // 0..1
  rangeKm: number | null
  sinceDate: string
}

export interface MonthSpend {
  month: string // YYYY-MM
  total: number
  liters: number
  count: number
}

export interface StationSummary {
  station: string
  count: number
  avgPrice: number
  liters: number
}

export type Period = '12m' | 'year' | 'all'

const sum = (aValues: number[]): number => aValues.reduce((fTotal, fValue) => fTotal + fValue, 0)
const median = (aValues: number[]): number => {
  const aSorted = [...aValues].sort((fLeft, fRight) => fLeft - fRight)
  const iMiddle = Math.floor(aSorted.length / 2)
  return aSorted.length % 2 ? aSorted[iMiddle] : (aSorted[iMiddle - 1] + aSorted[iMiddle]) / 2
}

/** Oldest first, the order the car lived them. */
export const chronological = (aRefuels: Refuel[]): Refuel[] =>
  [...aRefuels].sort(
    (oLeft, oRight) =>
      oLeft.date.localeCompare(oRight.date) ||
      (oLeft.odometer ?? 0) - (oRight.odometer ?? 0) ||
      oLeft.updatedAt.localeCompare(oRight.updatedAt),
  )

const legsBetween = (aOrdered: Refuel[], oDoubtful: Set<string>): TankLeg[] => {
  const aLegs: TankLeg[] = []
  let iStart = -1
  aOrdered.forEach((oRefuel, iIndex) => {
    if (!oRefuel.full || oRefuel.odometer === null || oDoubtful.has(oRefuel.id)) return
    if (iStart >= 0) {
      const km = oRefuel.odometer - (aOrdered[iStart].odometer as number)
      const aBurnt = aOrdered.slice(iStart + 1, iIndex + 1)
      const fLiters = sum(aBurnt.map((oItem) => oItem.liters))
      if (km > 0) {
        aLegs.push({
          refuelId: oRefuel.id,
          date: oRefuel.date,
          km,
          liters: fLiters,
          cost: sum(aBurnt.map((oItem) => oItem.total)),
          consumption: (fLiters / km) * 100,
          tripConsumption: aBurnt.length === 1 ? oRefuel.tripConsumption : null,
        })
      }
    }
    iStart = iIndex
  })
  return aLegs
}

/** Odometer readings that cannot be right: they go backwards, or the litres poured in
    between do not match the distance. The one that clashes with most others is set apart. */
export function findDoubtfulReadings(aRefuels: Refuel[], fTankLiters: number): Set<string> {
  const aOrdered = chronological(aRefuels)
  const oDoubtful = new Set<string>()
  // Single tanks with a figure a real car can have: a wrong reading must not set the reference
  const aCredible = legsBetween(aOrdered, oDoubtful)
    .filter((oLeg) => oLeg.liters <= fTankLiters * 1.2)
    .map((oLeg) => oLeg.consumption)
    .filter((fConsumption) => fConsumption > 2.5 && fConsumption < 15)
  const fReference = aCredible.length ? median(aCredible) : FALLBACK_CONSUMPTION

  const clash = (iFrom: number, iTo: number): boolean => {
    const km = (aOrdered[iTo].odometer as number) - (aOrdered[iFrom].odometer as number)
    if (km <= 0) return true
    const fLiters = sum(aOrdered.slice(iFrom + 1, iTo + 1).map((oItem) => oItem.liters))
    // Nobody knows how full the tank was at each end: up to one tank of slack either way
    const bBothFull = aOrdered[iFrom].full && aOrdered[iTo].full
    const fSlack = bBothFull ? 2 : fTankLiters
    const fLowest = ((fLiters - fSlack) / km) * 100
    const fHighest = ((fLiters + fSlack) / km) * 100
    return fLowest > fReference * HIGHEST_FACTOR || fHighest < fReference * LOWEST_FACTOR
  }

  for (;;) {
    const aIndexes = aOrdered.flatMap((oItem, iIndex) =>
      oItem.odometer !== null && !oDoubtful.has(oItem.id) ? [iIndex] : [],
    )
    const mClashes = new Map<number, number>()
    aIndexes.forEach((iFrom, iPosition) => {
      for (const iTo of aIndexes.slice(iPosition + 1)) {
        if (!clash(iFrom, iTo)) continue
        mClashes.set(iFrom, (mClashes.get(iFrom) ?? 0) + 1)
        mClashes.set(iTo, (mClashes.get(iTo) ?? 0) + 1)
      }
    })
    if (mClashes.size === 0) return oDoubtful
    // Ties go to the oldest: what was written down last is easier to trust
    const [iWorst] = [...mClashes].sort((aLeft, aRight) => aRight[1] - aLeft[1] || aLeft[0] - aRight[0])[0]
    oDoubtful.add(aOrdered[iWorst].id)
  }
}

export function tankLegs(aRefuels: Refuel[], fTankLiters: number): TankLeg[] {
  return legsBetween(chronological(aRefuels), findDoubtfulReadings(aRefuels, fTankLiters))
}

/** Weighted by distance, not the plain average of each tank. */
export function averageConsumption(aLegs: TankLeg[]): number | null {
  const km = sum(aLegs.map((oLeg) => oLeg.km))
  return km > 0 ? (sum(aLegs.map((oLeg) => oLeg.liters)) / km) * 100 : null
}

/** Litres burnt per day lately. Needs no odometer, only dates. */
export function litersPerDay(aRefuels: Refuel[]): number | null {
  const aOrdered = chronological(aRefuels)
  const oLast = aOrdered.at(-1)
  if (!oLast || aOrdered.length < 2) return null
  // Last four months, or as far back as needed to have two refuels
  let iFrom = aOrdered.findIndex((oItem) => daysBetween(oItem.date, oLast.date) <= 120)
  if (iFrom >= aOrdered.length - 1) iFrom = aOrdered.length - 2
  const iDays = daysBetween(aOrdered[iFrom].date, oLast.date)
  // The first one filled the past, not this stretch
  return iDays > 0 ? sum(aOrdered.slice(iFrom + 1).map((oItem) => oItem.liters)) / iDays : null
}

/** What should be left in the tank today, replaying every refuel since the last time it was full. */
export function estimateTank(aRefuels: Refuel[], oSettings: Settings, sToday: string): TankEstimate | null {
  const aOrdered = chronological(aRefuels)
  const iFull = aOrdered.findLastIndex((oItem) => oItem.full)
  const fPerDay = litersPerDay(aRefuels)
  if (iFull < 0 || fPerDay === null) return null
  let fLevel = oSettings.tankLiters
  let sDate = aOrdered[iFull].date
  for (const oRefuel of aOrdered.slice(iFull + 1)) {
    fLevel = Math.max(0, fLevel - fPerDay * daysBetween(sDate, oRefuel.date))
    fLevel = Math.min(oSettings.tankLiters, fLevel + oRefuel.liters)
    sDate = oRefuel.date
  }
  fLevel = Math.max(0, fLevel - fPerDay * Math.max(0, daysBetween(sDate, sToday)))
  const fConsumption = averageConsumption(tankLegs(aRefuels, oSettings.tankLiters).slice(-6))
  return {
    liters: fLevel,
    ratio: fLevel / oSettings.tankLiters,
    rangeKm: fConsumption ? (fLevel / fConsumption) * 100 : null,
    sinceDate: aOrdered[iFull].date,
  }
}

/** Day the tank will be as empty as it usually is when this person stops at the pump. */
export function nextRefuelDate(aRefuels: Refuel[], oSettings: Settings, sToday: string): string | null {
  const oTank = estimateTank(aRefuels, oSettings, sToday)
  const fPerDay = litersPerDay(aRefuels)
  const aFills = chronological(aRefuels).filter((oItem) => oItem.full).slice(-6)
  if (!oTank || !fPerDay || aFills.length < 2) return null
  const fUsualLeft = Math.max(0, oSettings.tankLiters - median(aFills.map((oItem) => oItem.liters)))
  const iDays = Math.max(0, Math.round((oTank.liters - fUsualLeft) / fPerDay))
  return toDayString(new Date(parseDay(sToday).getTime() + iDays * DAY_MS))
}

export function inPeriod(aRefuels: Refuel[], sPeriod: Period, sToday: string): Refuel[] {
  if (sPeriod === 'all') return aRefuels
  if (sPeriod === 'year') return aRefuels.filter((oItem) => oItem.date.slice(0, 4) === sToday.slice(0, 4))
  const dFrom = parseDay(sToday)
  dFrom.setFullYear(dFrom.getFullYear() - 1)
  const sFrom = toDayString(dFrom)
  return aRefuels.filter((oItem) => oItem.date > sFrom)
}

export const averagePrice = (aRefuels: Refuel[]): number | null => {
  const fLiters = sum(aRefuels.map((oItem) => oItem.liters))
  return fLiters > 0 ? sum(aRefuels.map((oItem) => oItem.total)) / fLiters : null
}

/** One entry per month from the first refuel to the last month asked for, empty months included. */
export function monthlySpend(aRefuels: Refuel[], sToday: string): MonthSpend[] {
  const aOrdered = chronological(aRefuels)
  if (aOrdered.length === 0) return []
  const mMonths = new Map<string, MonthSpend>()
  const dCursor = parseDay(`${aOrdered[0].date.slice(0, 7)}-01`)
  const sLastDate = aOrdered.at(-1)!.date
  const sEnd = (sLastDate > sToday ? sLastDate : sToday).slice(0, 7)
  for (;;) {
    const sMonth = toDayString(dCursor).slice(0, 7)
    mMonths.set(sMonth, { month: sMonth, total: 0, liters: 0, count: 0 })
    if (sMonth >= sEnd) break
    dCursor.setMonth(dCursor.getMonth() + 1)
  }
  for (const oRefuel of aOrdered) {
    const oMonth = mMonths.get(oRefuel.date.slice(0, 7))
    if (!oMonth) continue
    oMonth.total += oRefuel.total
    oMonth.liters += oRefuel.liters
    oMonth.count += 1
  }
  return [...mMonths.values()]
}

export function byStation(aRefuels: Refuel[]): StationSummary[] {
  const mStations = new Map<string, Refuel[]>()
  for (const oRefuel of aRefuels) {
    const sStation = oRefuel.station.trim()
    if (sStation) mStations.set(sStation, [...(mStations.get(sStation) ?? []), oRefuel])
  }
  return [...mStations]
    .map(([sStation, aItems]) => ({
      station: sStation,
      count: aItems.length,
      avgPrice: averagePrice(aItems) as number,
      liters: sum(aItems.map((oItem) => oItem.liters)),
    }))
    .sort((oLeft, oRight) => oLeft.avgPrice - oRight.avgPrice)
}

export interface Summary {
  count: number
  spent: number
  liters: number
  monthlyAverage: number
  avgPrice: number | null
  cheapest: Refuel | null
  dearest: Refuel | null
  consumption: number | null
  costPer100: number | null
  legs: TankLeg[]
  km: number
  daysBetweenRefuels: number | null
  /** Car computer against the pump, in percent: -2 means the car says 2 % less than the truth. */
  computerBias: number | null
}

export function summarize(aAll: Refuel[], aPeriod: Refuel[], fTankLiters: number, sToday: string): Summary {
  const oIds = new Set(aPeriod.map((oItem) => oItem.id))
  const aLegs = tankLegs(aAll, fTankLiters).filter((oLeg) => oIds.has(oLeg.refuelId))
  const aByPrice = [...aPeriod].sort((oLeft, oRight) => oLeft.price - oRight.price)
  const aOrdered = chronological(aPeriod)
  const aMonths = monthlySpend(aPeriod, sToday)
  const fSpent = sum(aPeriod.map((oItem) => oItem.total))
  const km = sum(aLegs.map((oLeg) => oLeg.km))
  const aCompared = aLegs.filter((oLeg) => oLeg.tripConsumption !== null)
  return {
    count: aPeriod.length,
    spent: fSpent,
    liters: sum(aPeriod.map((oItem) => oItem.liters)),
    monthlyAverage: aMonths.length ? fSpent / aMonths.length : 0,
    avgPrice: averagePrice(aPeriod),
    cheapest: aByPrice[0] ?? null,
    dearest: aByPrice.at(-1) ?? null,
    consumption: averageConsumption(aLegs),
    costPer100: km > 0 ? (sum(aLegs.map((oLeg) => oLeg.cost)) / km) * 100 : null,
    legs: aLegs,
    km,
    daysBetweenRefuels:
      aOrdered.length > 1 ? daysBetween(aOrdered[0].date, aOrdered.at(-1)!.date) / (aOrdered.length - 1) : null,
    computerBias: aCompared.length
      ? (sum(aCompared.map((oLeg) => (oLeg.tripConsumption as number) * oLeg.km)) /
          sum(aCompared.map((oLeg) => oLeg.consumption * oLeg.km)) -
          1) *
        100
      : null,
  }
}
