import { round2, round3, type DataDoc, type Refuel } from '../domain/types'
import { DAY_MS, toDayString } from '../domain/format'

const aStations = ['Ballenoil', 'Plenoil', 'Repsol', 'Ballenoil', 'Petroprix', 'Ballenoil']

/** Made-up log that always ends a few days ago. Same numbers every time. */
export function demoDoc(): DataDoc {
  let iSeed = 7
  const random = (): number => {
    iSeed = (iSeed * 16807) % 2147483647
    return iSeed / 2147483647
  }
  const aRefuels: Refuel[] = []
  let iTime = Date.now() - 4 * DAY_MS
  const aGaps = Array.from({ length: 27 }, () => 14 + Math.round(random() * 14))
  let iOdometer = 14_180
  aGaps.forEach((iGap, iIndex) => {
    const fConsumption = 4.9 + Math.sin(iIndex / 4) * 0.45 + random() * 0.35
    const km = Math.round(iGap * (17 + random() * 9))
    const fLiters = round2((km * fConsumption) / 100)
    const iStation = Math.floor(random() * aStations.length)
    const fPrice = round3(1.46 + Math.sin(iIndex / 5.2) * 0.09 + (iStation === 2 ? 0.11 : 0) + random() * 0.03)
    aRefuels.push({
      id: `demo-${iIndex}`,
      date: toDayString(new Date(iTime)),
      total: round2(fLiters * fPrice),
      liters: fLiters,
      price: fPrice,
      odometer: iOdometer,
      full: true,
      station: aStations[iStation],
      tripConsumption: Math.round((fConsumption - 0.12) * 10) / 10,
      notes: '',
      updatedAt: new Date(iTime).toISOString(),
    })
    iOdometer -= km
    iTime -= iGap * DAY_MS
  })
  return { v: 1, refuels: aRefuels, deleted: {}, settings: { carName: 'Coche de ejemplo', tankLiters: 36, updatedAt: '2020-01-01T00:00:00.000Z' } }
}
