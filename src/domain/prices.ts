/* Which petrol station pays off: price, distance and what the way there and back burns. */

import { DAY_MS, formatDay } from './format'
import { distanceKm, plainText, splitStation, stationLabel, type Point, type Station } from './stations'

export type Fuel = '95' | '98' | 'diesel'
/** product: its number in the service of the Ministry. field: its column in the full register. */
export const mFuels: Record<Fuel, { label: string; product: number; field: string }> = {
  95: { label: 'gasolina 95', product: 1, field: 'Precio Gasolina 95 E5' },
  98: { label: 'gasolina 98', product: 3, field: 'Precio Gasolina 98 E5' },
  diesel: { label: 'diésel', product: 4, field: 'Precio Gasoleo A' },
}

/** Province numbers of the INE, which are the ones the service uses. */
const mProvinces: Record<string, string> = Object.fromEntries(
  ('araba-alava:01 albacete:02 alicante:03 almeria:04 avila:05 badajoz:06 balears-illes:07 barcelona:08 burgos:09 caceres:10 cadiz:11 castellon-castello:12 ciudad-real:13 ' +
    'cordoba:14 a-coruna:15 cuenca:16 girona:17 granada:18 guadalajara:19 gipuzkoa:20 huelva:21 huesca:22 jaen:23 leon:24 lleida:25 la-rioja:26 lugo:27 madrid:28 malaga:29 murcia:30 ' +
    'navarra:31 ourense:32 asturias:33 palencia:34 las-palmas:35 pontevedra:36 salamanca:37 santa-cruz-de-tenerife:38 cantabria:39 segovia:40 sevilla:41 soria:42 tarragona:43 teruel:44 ' +
    'toledo:45 valencia-valencia:46 valladolid:47 bizkaia:48 zamora:49 zaragoza:50 ceuta:51 melilla:52')
    .split(' ')
    .map((sPair) => sPair.split(':')),
)
/** "Alcobendas, Madrid" -> "28". */
export const provinceOf = (sTown: string): string | null => mProvinces[plainText(sTown.split(', ').at(-1) ?? '').replace(/ /g, '-')] ?? null

/** The provinces with a petrol station inside the circle: near a border there is more than one. */
export function provincesAround(aStations: Station[], oFrom: Point, fRadius: number): string[] {
  const mNearest = new Map<string, number>()
  for (const oStation of aStations) {
    const km = distanceKm(oFrom, oStation)
    if (km > fRadius) continue
    const sProvince = provinceOf(oStation.town)
    if (sProvince) mNearest.set(sProvince, Math.min(km, mNearest.get(sProvince) ?? Infinity))
  }
  return [...mNearest].sort((aLeft, aRight) => aLeft[1] - aRight[1]).map(([sProvince]) => sProvince)
}

/* --- What the service answers ------------------------------------------------------------- */

export interface PriceRow extends Point {
  province: string
  brand: string
  address: string
  town: string
  price: number
  hours: string
}
export interface PriceSheet {
  at: string // "2026-12-26T14:30", Spanish time, as the Ministry gives it
  rows: PriceRow[]
}

const toNumber = (vValue: unknown): number => Number(String(vValue ?? '').trim().replace(',', '.') || NaN)

/** "RONDA SEGOVIA, 37" -> "Ronda Segovia, 37". Only for the ones that are not in the app's list. */
export const calmCapitals = (sText: string): string =>
  sText.trim().toLowerCase().replace(/(^|[\s(/.'-])(\p{L})(?=\p{L}{2})/gu, (_, sBefore: string, sLetter: string) => sBefore + sLetter.toUpperCase()).replace(/ (De|Del|La|Las|Los|El|Y)(?= )/g, (sWord) => sWord.toLowerCase())

/** Reads the answer of the Ministry, and also the copy in GitHub, which has the same shape. */
export function readSheet(oRaw: { Fecha?: string; ListaEESSPrecio?: Record<string, string>[] }, sProvince: string, sFuel: Fuel): PriceSheet {
  const oDate = oRaw.Fecha?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})/)
  if (!oDate || !Array.isArray(oRaw.ListaEESSPrecio)) throw new Error('Not a price list')
  const [, sDay, sMonth, sYear, sHour, sMinute] = oDate
  const rows = oRaw.ListaEESSPrecio.flatMap((oItem): PriceRow[] => {
    const price = toNumber(oItem.PrecioProducto ?? oItem[mFuels[sFuel].field])
    const latitude = toNumber(oItem.Latitud)
    const longitude = toNumber(oItem['Longitud (WGS84)'])
    // R: only for members of a cooperative. And a price outside this range is a typing mistake
    if (!(price > 0.5 && price < 3.5) || !latitude || Number.isNaN(longitude) || oItem['Tipo Venta']?.trim() === 'R') return []
    return [{ province: sProvince, latitude, longitude, price, brand: calmCapitals(oItem['Rótulo'] ?? ''), address: calmCapitals(oItem['Dirección'] ?? ''), town: calmCapitals(oItem.Municipio ?? oItem.Localidad ?? ''), hours: oItem.Horario?.trim() ?? '' }]
  })
  return { at: `${sYear}-${sMonth.padStart(2, '0')}-${sDay.padStart(2, '0')}T${sHour.padStart(2, '0')}:${sMinute}`, rows }
}

/* --- Comparing ----------------------------------------------------------------------------- */

export interface Offer extends Point {
  label: string
  brand: string
  place: string
  province: string
  price: number
  km: number
  hours: string
  saving: number // euros against filling at the average price of the area, with the way there and back taken off
}
export interface Comparison {
  offers: Offer[] // the one that saves most, first
  average: number | null
}

/** Roads are longer than the straight line. 1.3 is the usual figure for a city and its surroundings. */
export const ROAD_FACTOR = 1.3
/** Litres burnt going there and back. */
export const detourLiters = (km: number, fConsumption: number): number => (2 * ROAD_FACTOR * km * fConsumption) / 100
/** At this distance, the price that costs the same in all as the average without going anywhere. */
export const breakEvenPrice = (fAverage: number, km: number, fLiters: number, fConsumption: number): number => (fAverage * fLiters) / (fLiters + detourLiters(km, fConsumption))

const spotKey = (oPoint: Point): string => `${Math.round(oPoint.latitude * 1e5)},${Math.round(oPoint.longitude * 1e5)}`

export const indexSpots = (aStations: Station[]): Map<string, Station> => new Map(aStations.map((oStation) => [spotKey(oStation), oStation]))
/** Gives the prices the same names as the list of stations, so that they match the ones already saved. */
export function nameRows(aRows: PriceRow[], mSpots: Map<string, Station>): (PriceRow & { label: string })[] {
  return aRows.map((oRow) => {
    const oStation = mSpots.get(spotKey(oRow))
    return { ...oRow, label: oStation?.label ?? stationLabel(oRow.brand || 'Sin rótulo', oRow.address, oRow.town) }
  })
}

export function compareOffers(aRows: (PriceRow & { label: string })[], oFrom: Point, oTrip: { radius: number; liters: number; consumption: number }): Comparison {
  // The two sides of a road with one name are one place: the cheaper counts
  const mPlaces = new Map<string, PriceRow & { label: string; km: number }>()
  for (const oRow of aRows) {
    const km = distanceKm(oFrom, oRow)
    const oKnown = mPlaces.get(oRow.label)
    if (km <= oTrip.radius && (!oKnown || oRow.price < oKnown.price)) mPlaces.set(oRow.label, { ...oRow, km })
  }
  const aNear = [...mPlaces.values()]
  if (!aNear.length) return { offers: [], average: null }
  const fAverage = aNear.reduce((fTotal, oRow) => fTotal + oRow.price, 0) / aNear.length
  const aOffers = aNear.map((oRow): Offer => {
    const { brand, place } = splitStation(oRow.label)
    const fCost = oRow.price * (oTrip.liters + detourLiters(oRow.km, oTrip.consumption))
    return { label: oRow.label, brand, place, province: oRow.province, latitude: oRow.latitude, longitude: oRow.longitude, price: oRow.price, km: oRow.km, hours: oRow.hours, saving: fAverage * oTrip.liters - fCost }
  })
  return { offers: aOffers.sort((oLeft, oRight) => oRight.saving - oLeft.saving || oLeft.km - oRight.km), average: fAverage }
}

/** "hoy a las 14:30", "ayer a las 9:05" or "el 24 dic a las 9:05". */
export function sayWhen(sAt: string, dNow = new Date()): string {
  const [sDay, sTime] = sAt.split('T')
  const dayAt = (dDate: Date): string => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(dDate)
  const sHour = sTime.replace(/^0/, '')
  if (sDay === dayAt(dNow)) return `hoy a las ${sHour}`
  if (sDay === dayAt(new Date(dNow.getTime() - DAY_MS))) return `ayer a las ${sHour}`
  return `el ${formatDay(sDay)} a las ${sHour}`
}

/* --- Places to search from ------------------------------------------------------------------ */

export interface Town extends Point {
  name: string // "Alcobendas, Madrid"
  count: number
}
export function listTowns(aStations: Station[]): Town[] {
  const mTowns = new Map<string, Station[]>()
  for (const oStation of aStations) {
    const aSame = mTowns.get(oStation.town)
    if (aSame) aSame.push(oStation)
    else mTowns.set(oStation.town, [oStation])
  }
  const middle = (aValues: number[]): number => aValues.sort((fLeft, fRight) => fLeft - fRight)[Math.floor(aValues.length / 2)]
  return [...mTowns]
    .map(([sName, aItems]) => ({ name: sName, count: aItems.length, latitude: middle(aItems.map((oItem) => oItem.latitude)), longitude: middle(aItems.map((oItem) => oItem.longitude)) }))
    .sort((oLeft, oRight) => oRight.count - oLeft.count)
}
/** The ones whose name starts like that go first, and among them the biggest. */
export function searchTowns(aTowns: Town[], sQuery: string, iLimit = 25): Town[] {
  const sWanted = plainText(sQuery)
  if (!sWanted) return []
  const aWords = sWanted.split(' ')
  const aFound = aTowns.filter((oTown) => aWords.every((sWord) => ` ${plainText(oTown.name)}`.includes(` ${sWord}`)))
  const starts = (oTown: Town): number => (plainText(oTown.name).startsWith(sWanted) ? 0 : 1)
  return aFound.sort((oLeft, oRight) => starts(oLeft) - starts(oRight) || oRight.count - oLeft.count).slice(0, iLimit)
}
