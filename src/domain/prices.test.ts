import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { clockAt, openState, readHours } from './hours'
import { breakEvenPrice, calmCapitals, compareOffers, indexSpots, listTowns, nameRows, provinceOf, provincesAround, readSheet, sayWhen, searchTowns } from './prices'
import { MADRID, readStationsFile, type StationsFile } from './stations'

const aStations = readStationsFile(JSON.parse(readFileSync('public/estaciones.json', 'utf8')) as StationsFile)
const at = (sTime: string): number => Number(sTime.split(':')[0]) * 60 + Number(sTime.split(':')[1])

describe('opening hours', () => {
  it('reads the ways the register writes them', () => {
    expect(openState('L-D: 24H', 2, at('03:00'))).toEqual({ open: true, text: 'Abierta 24 h' })
    expect(openState('L-V: 06:00-22:00; S: 07:00-21:00; D: 08:00-20:00', 0, at('21:30'))).toEqual({ open: true, text: 'Abierta hasta las 22:00' })
    expect(openState('L-V: 06:00-22:00; S: 07:00-21:00; D: 08:00-20:00', 4, at('23:30'))).toEqual({ open: false, text: 'Cerrada hasta mañana a las 7:00' })
    expect(openState('L-V: 08:00-13:30 y 15:30-20:00', 1, at('14:00'))).toEqual({ open: false, text: 'Cerrada hasta las 15:30' })
    expect(openState('L-V: 08:00-13:30 y 15:30-20:00', 4, at('21:00'))).toEqual({ open: false, text: 'Cerrada hasta el lunes a las 8:00' })
  })
  it('knows that some close after midnight', () => {
    expect(openState('L-D: 06:00-02:00', 3, at('01:15'))).toEqual({ open: true, text: 'Abierta hasta las 2:00' })
    expect(openState('L-D: 06:00-00:00', 3, at('23:59'))).toEqual({ open: true, text: 'Abierta hasta las 0:00' })
    expect(openState('L-D: 06:00-00:00', 3, at('00:10'))).toEqual({ open: false, text: 'Cerrada hasta las 6:00' })
  })
  it('says nothing when it does not understand', () => {
    expect(readHours('Consultar')).toBeNull()
    expect(readHours('L: 07:00-22:00')).toBeNull() // only Monday: a form half filled in
    expect(readHours('L-S: 8:00 -14:00; D: 7:00-10:00')).not.toBeNull()
    expect(openState('', 0, 0)).toBeNull()
  })
  it('uses the time of the station', () => {
    const dNow = new Date('2026-12-28T10:30:00Z') // Monday
    expect(clockAt('28', dNow)).toEqual({ day: 0, minute: at('11:30') })
    expect(clockAt('35', dNow)).toEqual({ day: 0, minute: at('10:30') })
  })
})

describe('provinces', () => {
  it('gives a number to every province in the list', () => {
    const oNumbers = new Set(aStations.map((oStation) => provinceOf(oStation.town)))
    expect(oNumbers.has(null)).toBe(false)
    expect(oNumbers.size).toBe(52)
    expect(provinceOf('Alcobendas, Madrid')).toBe('28')
    expect(provinceOf('Palma, Balears (Illes)')).toBe('07')
  })
  it('asks for both sides of a border, the nearest first', () => {
    expect(provincesAround(aStations, MADRID, 10)).toEqual(['28'])
    expect(provincesAround(aStations, { latitude: 40.633, longitude: -3.166 }, 25).slice(0, 2)).toEqual(['19', '28']) // Guadalajara
  })
})

const row = (sBrand: string, sPrice: string, fKm: number, oMore = {}) => ({
  'Rótulo': sBrand, 'Dirección': 'CALLE DE LA PRUEBA, 1', Municipio: 'Madrid', Horario: 'L-D: 24H', 'Tipo Venta': 'P', PrecioProducto: sPrice,
  Latitud: String(40 + fKm / 111.195).replace('.', ','), 'Longitud (WGS84)': '-3,700000', ...oMore,
})
const oHome = { latitude: 40, longitude: -3.7 }

describe('prices', () => {
  it('reads the answer of the Ministry and the copy', () => {
    const oSheet = readSheet({ Fecha: '26/12/2026 9:05:13', ListaEESSPrecio: [row('UNA', '1,459', 1), row('SOCIOS', '1,100', 1, { 'Tipo Venta': 'R' }), row('SIN PRECIO', '', 1), row('ERRATA', '14,59', 1)] }, '28', '95')
    expect(oSheet.at).toBe('2026-12-26T09:05')
    expect(oSheet.rows).toHaveLength(1)
    expect(oSheet.rows[0]).toMatchObject({ brand: 'Una', price: 1.459, address: 'Calle de la Prueba, 1' })
    const oCopy = readSheet({ Fecha: '26/12/2026 09:05', ListaEESSPrecio: [{ ...row('UNA', '', 1), PrecioProducto: undefined as unknown as string, 'Precio Gasoleo A': '1,399' }] }, '28', 'diesel')
    expect(oCopy.rows[0].price).toBe(1.399)
    expect(() => readSheet({ Fecha: undefined }, '28', '95')).toThrow()
  })
  it('takes the way there and back off the saving', () => {
    const oSheet = readSheet({ Fecha: '26/12/2026 09:05:00', ListaEESSPrecio: [row('CERCA', '1,440', 0), row('LEJOS', '1,400', 10), row('CARA', '1,600', 1)] }, '28', '95')
    const oResult = compareOffers(nameRows(oSheet.rows, new Map()), oHome, { radius: 15, liters: 20, consumption: 5 })
    expect(oResult.average).toBeCloseTo(1.48, 6)
    expect(oResult.offers.map((oOffer) => oOffer.brand)).toEqual(['Cerca', 'Lejos', 'Cara'])
    expect(oResult.offers[0].saving).toBeCloseTo(0.8, 2)
    // 26 km of road at 5 L/100 km are 1,3 L: what it saves at the pump, 1,60 €, stays at minus 0,22 €
    expect(oResult.offers[1].saving).toBeCloseTo(1.6 - 1.3 * 1.4, 2)
    expect(breakEvenPrice(1.48, 10, 20, 5)).toBeCloseTo((1.48 * 20) / 21.3, 6)
  })
  it('leaves out what is beyond the circle', () => {
    const oSheet = readSheet({ Fecha: '26/12/2026 09:05:00', ListaEESSPrecio: [row('LEJOS', '1,400', 10)] }, '28', '95')
    expect(compareOffers(nameRows(oSheet.rows, new Map()), oHome, { radius: 5, liters: 20, consumption: 5 })).toEqual({ offers: [], average: null })
  })
  it('says when they are from', () => {
    const dNow = new Date('2026-12-25T23:40:00Z') // already the 26th in Spain
    expect(sayWhen('2026-12-26T00:30', dNow)).toBe('hoy a las 0:30')
    expect(sayWhen('2026-12-25T21:41', dNow)).toBe('ayer a las 21:41')
    expect(sayWhen('2026-12-20T09:05', dNow)).toBe('el 20 dic a las 9:05')
  })
  it('uses the names of the list of stations', () => {
    const oStation = aStations.find((oItem) => oItem.label.startsWith('Repsol, Ctra. Colmenar Viejo'))!
    const [oNamed] = nameRows([{ ...oStation, province: '28', price: 1.5, hours: '' }], indexSpots(aStations))
    expect(oNamed.label).toBe(oStation.label)
    expect(calmCapitals('AVENIDA DE LA PAZ, S/N')).toBe('Avenida de la Paz, s/n')
  })
})

describe('towns', () => {
  const aTowns = listTowns(aStations)
  it('finds them by the start of the name, the biggest first', () => {
    expect(aTowns[0].name).toBe('Madrid')
    expect(searchTowns(aTowns, 'valenc')[0].name).toBe('Valencia, Valencia / València')
    expect(searchTowns(aTowns, 'alcobendas')[0].name).toBe('Alcobendas, Madrid')
    expect(searchTowns(aTowns, '')).toEqual([])
  })
})
