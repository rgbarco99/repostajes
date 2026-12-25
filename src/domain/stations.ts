/* Petrol stations: search as you type and work out where a photo was taken. */

export interface Point {
  latitude: number
  longitude: number
}

export interface Station extends Point {
  brand: string
  address: string
  town: string // "Alcobendas, Madrid"
  label: string // what is saved in the refuel
  words: string // plain text to search in, words separated by spaces
}

/** public/estaciones.json, as scripts/update_stations.py writes it. */
export interface StationsFile {
  updated: string
  brands: string[]
  towns: string[]
  stations: [iBrand: number, sAddress: string, iTown: number, iLatitude: number, iLongitude: number, sPostcode: string][]
}

/** Where to start when nobody has said where they are. */
export const MADRID: Point = { latitude: 40.4168, longitude: -3.7038 }

const mSynonyms: Record<string, string> = {
  avenida: 'av', avda: 'av', avinguda: 'av', calle: 'c', carrer: 'c', carretera: 'ctra', poligono: 'pol', plaza: 'pl', paseo: 'pº', kilometro: 'km',
  plenoil: 'plenergy', // it changed its name
}
const oIgnored = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'en', 'y', 'gasolinera', 'estacion', 'servicio'])

export const plainText = (sText: string): string =>
  sText.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9º-]+/g, ' ').trim()

const toWords = (sText: string): string[] => plainText(sText).split(' ').filter(Boolean).map((sWord) => mSynonyms[sWord] ?? sWord)

export const stationLabel = (sBrand: string, sAddress: string, sTown: string): string =>
  [sBrand, sAddress, sTown.split(', ')[0]].filter(Boolean).join(', ')

/** A saved name in two parts: "Ballenoil" and "C. Alcalá, 415, Madrid". */
export const splitStation = (sLabel: string): { brand: string; place: string } => {
  const iComma = sLabel.indexOf(', ')
  return iComma < 0 ? { brand: sLabel, place: '' } : { brand: sLabel.slice(0, iComma), place: sLabel.slice(iComma + 2) }
}

export function readStationsFile(oFile: StationsFile): Station[] {
  return oFile.stations.map(([iBrand, sAddress, iTown, iLatitude, iLongitude, sPostcode]) => {
    const sBrand = oFile.brands[iBrand]
    const sTown = oFile.towns[iTown]
    return {
      brand: sBrand,
      address: sAddress,
      town: sTown,
      latitude: iLatitude / 1e5,
      longitude: iLongitude / 1e5,
      label: stationLabel(sBrand, sAddress, sTown),
      words: ` ${toWords(`${sBrand} ${sAddress} ${sTown} ${sPostcode ?? ''}`).join(' ')}`,
    }
  })
}

const RADIANS = Math.PI / 180
/** Good to a few metres at the distances that matter here. */
export function distanceKm(oFrom: Point, oTo: Point): number {
  const fEast = (oTo.longitude - oFrom.longitude) * Math.cos(((oFrom.latitude + oTo.latitude) / 2) * RADIANS)
  return Math.hypot(oTo.latitude - oFrom.latitude, fEast) * 111.195
}

export interface FoundStation {
  station: Station
  km: number
}

/** Nearest first. With text, the ones that match more of its words go before: typing the
    neighbourhood, which the register does not know, must not leave the list empty. */
export function searchStations(aStations: Station[], sQuery: string, oFrom: Point, iLimit = 30): FoundStation[] {
  const aWords = toWords(sQuery).filter((sWord) => !oIgnored.has(sWord))
  const aFound: (FoundStation & { iMatched: number })[] = []
  let iMost = 0
  for (const oStation of aStations) {
    let iMatched = 0
    for (const sWord of aWords) if (oStation.words.includes(` ${sWord}`)) iMatched++
    if (aWords.length && iMatched === 0) continue
    if (iMatched > iMost) iMost = iMatched
    aFound.push({ station: oStation, km: distanceKm(oFrom, oStation), iMatched })
  }
  return aFound
    .filter((oItem) => oItem.iMatched === iMost)
    .sort((oLeft, oRight) => oLeft.km - oRight.km)
    .slice(0, iLimit)
    .map(({ station, km }) => ({ station, km }))
}

const HERE_KM = 0.25
const HERE_SAME_BRAND_KM = 0.7

/** The station at a point, or null if none is close enough to be sure. A brand read in the
    photo, or having been there before, decides between two that are next to each other. */
export function stationAt(aStations: Station[], oPoint: Point, oClues: { brand?: string | null; usedLabels?: string[] } = {}): FoundStation | null {
  const aNear = aStations
    .map((oStation) => ({ station: oStation, km: distanceKm(oPoint, oStation) }))
    .filter((oItem) => oItem.km <= HERE_SAME_BRAND_KM)
    .sort((oLeft, oRight) => oLeft.km - oRight.km)
  if (oClues.brand) {
    const sBrand = toWords(oClues.brand)[0]
    const oSameBrand = aNear.find((oItem) => toWords(oItem.station.brand).includes(sBrand))
    if (oSameBrand) return oSameBrand
  }
  const aHere = aNear.filter((oItem) => oItem.km <= HERE_KM)
  return aHere.find((oItem) => oClues.usedLabels?.includes(oItem.station.label)) ?? aHere[0] ?? null
}

/** "350 m", "1,4 km", "23 km". */
export const formatDistance = (km: number): string =>
  km < 0.995 ? `${Math.max(10, Math.round(km * 100) * 10)} m` : `${km < 10 ? km.toFixed(1).replace('.', ',') : Math.round(km)} km`
