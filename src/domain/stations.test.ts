import { describe, expect, it } from 'vitest'
import { distanceKm, formatDistance, MADRID, readStationsFile, searchStations, stationAt, type StationsFile } from './stations'

const oFile: StationsFile = {
  updated: '2026-12-25',
  brands: ['Repsol', 'Ballenoil', 'Plenergy'],
  towns: ['Madrid', 'Alcobendas, Madrid', 'Córdoba', 'A Coruña'],
  stations: [
    [0, 'C. Goya, 24', 0, 4042500, -368400, '28001'], [1, 'C. Alcalá, 415', 0, 4043500, -363900, '28027'], [1, 'Av. España, 10', 1, 4054000, -363500, '28108'],
    [2, 'Av. España, 12', 1, 4054100, -363450, '28108'], [1, 'Ctra. N-4 km 392', 2, 3788800, -477900, '14014'], [0, 'Ronda de Nelle', 3, 4336200, -841100, '15010'],
  ],
}
const aStations = readStationsFile(oFile)
const labels = (sQuery: string, oFrom = MADRID) => searchStations(aStations, sQuery, oFrom).map((oItem) => oItem.station.label)

describe('search', () => {
  it('starts with the nearest to Madrid', () => {
    expect(labels('')[0]).toBe('Repsol, C. Goya, 24, Madrid')
    expect(labels('').at(-1)).toContain('A Coruña')
  })
  it('puts first the nearest to where you are', () => {
    expect(labels('ballenoil', { latitude: 37.9, longitude: -4.78 })[0]).toContain('Córdoba')
  })
  it('narrows down with every word, without accents and from the start of each word', () => {
    expect(labels('balle')).toHaveLength(3)
    expect(labels('BALLE alcala')).toEqual(['Ballenoil, C. Alcalá, 415, Madrid'])
    expect(labels('cordoba')).toHaveLength(1)
    expect(labels('coruna')).toHaveLength(1)
    expect(labels('28108')).toHaveLength(2)
  })
  it('understands words the register shortens, and old names', () => {
    expect(labels('avenida de españa')).toHaveLength(2)
    expect(labels('plenoil')).toEqual(['Plenergy, Av. España, 12, Alcobendas'])
  })
  it('keeps the rest of the matches when one word is unknown', () => {
    expect(labels('ballenoil fuencarral')).toHaveLength(3)
    expect(labels('zzz')).toHaveLength(0)
  })
})

describe('where the photo was taken', () => {
  const oForecourt = { latitude: 40.54065, longitude: -3.63475 } // between two stations, closer to the second
  it('takes the nearest one', () => {
    expect(stationAt(aStations, oForecourt)?.station.brand).toBe('Plenergy')
  })
  it('lets the brand in the photo, or a previous visit, decide', () => {
    expect(stationAt(aStations, oForecourt, { brand: 'Ballenoil' })?.station.brand).toBe('Ballenoil')
    expect(stationAt(aStations, oForecourt, { brand: 'Plenoil' })?.station.brand).toBe('Plenergy')
    expect(stationAt(aStations, oForecourt, { usedLabels: ['Ballenoil, Av. España, 10, Alcobendas'] })?.station.brand).toBe('Ballenoil')
  })
  it('says nothing at home', () => {
    expect(stationAt(aStations, { latitude: 40.48, longitude: -3.7 })).toBeNull()
  })
})

it('measures and writes distances', () => {
  expect(distanceKm(MADRID, { latitude: 41.3874, longitude: 2.1686 })).toBeCloseTo(505, -1)
  expect([formatDistance(0.004), formatDistance(0.348), formatDistance(0.997), formatDistance(1.44), formatDistance(23.4)]).toEqual(['10 m', '350 m', '1,0 km', '1,4 km', '23 km'])
})
