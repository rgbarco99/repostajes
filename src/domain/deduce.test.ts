import { describe, expect, it } from 'vitest'
import { deduce, type Context, type Reading } from './deduce'

const read = (text: string, cx: number, cy: number, w: number, h: number, oExtra: Partial<Reading> = {}): Reading => ({
  text, confidence: 0.95, box: { cx, cy, w, h, angle: 0 }, source: 'print', ...oExtra,
})
const seg = (text: string, cx: number, cy: number, w: number, h: number, oExtra: Partial<Reading> = {}) =>
  read(text, cx, cy, w, h, { source: 'segment', ...oExtra })
const oContext: Context = { lastOdometer: 7068, daysSinceLast: 20, today: '2026-12-25' }

/* What the reader gives for a real pump: buttons, small print and all */
const aNoise = [
  read('TotalE', 93, 435, 127, 43), read('Litros', 105, 562, 101, 40), read('E/Litro', 920, 528, 67, 30), read('VMIN 5L', 211, 707, 43, 18),
  read('10', 485, 778, 41, 27), read('50', 543, 773, 27, 12), read('1.SELECCIONECANTID', 893, 820, 120, 23), read('2.DESCUELGUEELBO', 893, 859, 122, 23),
  read('PAGOCONTARJ', 761, 1025, 378, 46),
]

describe('pump', () => {
  it('finds total, litres and price among the rest', () => {
    const oResult = deduce([...aNoise, seg('26.70', 484, 456, 237, 148), seg('19.65', 495, 566, 183, 113), seg('1.359', 682, 428, 109, 63)], oContext)
    expect(oResult).toMatchObject({ kind: 'pump', verified: true })
    expect([oResult.fields.total?.value, oResult.fields.liters?.value, oResult.fields.price?.value]).toEqual([26.70, 19.65, 1.359])
  })
  it('puts the decimal point back when the display lost it', () => {
    const { fields: oFields } = deduce([seg('2670', 484, 456, 237, 148), seg('1965', 495, 566, 183, 113), seg('1359', 682, 428, 109, 63)], oContext)
    expect([oFields.total?.value, oFields.liters?.value, oFields.price?.value]).toEqual([26.70, 19.65, 1.359])
  })
  it('works with no labels, another order and other prices on the panel', () => {
    const { fields: oFields } = deduce([
      seg('1.499', 100, 600, 80, 40), seg('1.459', 200, 600, 80, 40), seg('1.619', 300, 600, 80, 40),
      seg('27.42', 300, 200, 200, 90), seg('40.01', 300, 350, 200, 90),
    ], oContext)
    expect([oFields.total?.value, oFields.liters?.value, oFields.price?.value]).toEqual([40.01, 27.42, 1.459])
  })
  it('repairs one misread digit with the other two figures', () => {
    const { fields: oFields } = deduce([
      seg('26.70', 484, 456, 237, 148), seg('16.65', 495, 566, 183, 113, { doubts: [{ index: 1, char: '9', ratio: 0.5 }] }), seg('1.359', 682, 428, 109, 63),
    ], oContext)
    expect(oFields.liters?.value).toBe(19.65)
  })
  it('works out the third figure when only two can be read', () => {
    const oResult = deduce([...aNoise, seg('26.70', 484, 440, 237, 120), seg('1.359', 720, 520, 109, 63)], oContext)
    expect(oResult.verified).toBe(false)
    expect(oResult.fields.liters).toEqual({ value: 19.65, box: null })
  })
  it('reads a receipt: round total, date and station', () => {
    const oResult = deduce([
      read('REPSOL', 200, 40, 160, 40), read('Fecha 05/03/2026 18:22', 200, 90, 240, 22), read('Litros', 80, 160, 80, 22), read('25,40', 320, 160, 60, 22),
      read('Precio/L', 90, 190, 90, 22), read('1,629', 320, 190, 60, 22), read('TOTAL', 80, 240, 80, 28), read('41,38', 320, 240, 70, 28),
      read('IVA 21%', 80, 280, 80, 22), read('7,18', 320, 280, 50, 22),
    ], oContext)
    expect(oResult).toMatchObject({ kind: 'pump', verified: true, station: 'Repsol', date: '2026-03-05' })
    expect(oResult.fields.total?.value).toBe(41.38)
  })
  it('admits it does not know', () => {
    expect(deduce(aNoise, oContext)).toMatchObject({ kind: 'unknown', fields: {} })
  })
})

describe('dashboard', () => {
  const aDash = [
    read('9C', 682, 219, 68, 43), read('4', 433, 284, 23, 22), read('3', 308, 319, 21, 27), read('x1000r/min', 431, 333, 103, 24), read('10', 537, 469, 18, 17),
    read('Tras reinicio', 419, 524, 141, 33), read('4.9L/100km', 446, 567, 173, 41), read('READY', 248, 724, 102, 36), read('7431km', 438, 743, 111, 37),
  ]
  it('finds the odometer and the consumption of the car', () => {
    const oResult = deduce(aDash, oContext)
    expect(oResult.kind).toBe('dashboard')
    expect(oResult.fields).toMatchObject({ odometer: { value: 7431 }, tripConsumption: { value: 4.9 } })
  })
  it('works the first time, with no previous reading', () => {
    expect(deduce(aDash, { ...oContext, lastOdometer: null, daysSinceLast: null }).fields.odometer?.value).toBe(7431)
  })
  it('still shows a reading lower than the last one, for the form to warn about', () => {
    expect(deduce(aDash, { ...oContext, lastOdometer: 14180 }).fields.odometer?.value).toBe(7431)
  })
  it('does not take the H of the temperature gauge for km/h', () => {
    const aGauge = [...aDash, read('H', 520, 720, 20, 24)]
    expect(deduce(aGauge, oContext).fields.odometer?.value).toBe(7431)
    expect(deduce([read('90 km/h', 520, 720, 90, 40)], { ...oContext, lastOdometer: null }).fields.odometer).toBeUndefined()
  })
  it.each(['6,3 l/100 km', '6,31/100km', '6,3/100km'])('reads the consumption even when the l gets lost: %s', (sText) => {
    expect(deduce([read(sText, 200, 800, 230, 44)], oContext).fields.tripConsumption?.value).toBe(6.3)
  })
  it('is not fooled by the range left or the trip counter', () => {
    const oResult = deduce([
      read('612 km', 700, 300, 90, 40), read('TRIP A 363.2 km', 420, 700, 160, 34), read('7431', 420, 743, 80, 37), read('km', 490, 743, 34, 30),
    ], oContext)
    expect(oResult.fields.odometer?.value).toBe(7431)
  })
})
