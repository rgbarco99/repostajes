import { expect, it } from 'vitest'
import { formatNumber, parseOdometer, parsePumpField, parseTyped } from './format'

it.each([['26,70', 26.70], ['26.70', 26.70], ['1.234,5', 1234.5], [' 30 € ', 30], ['', null], ['abc', null]])('reads %j', (sText, fValue) => {
  expect(parseTyped(sText)).toBe(fValue)
})
it.each([['2670', 'total', 26.70], ['20', 'total', 20], ['1965', 'liters', 19.65], ['1359', 'price', 1.359], ['149', 'price', 1.49], ['1,359', 'price', 1.359]] as const)('puts the comma nobody typed: %s as %s', (sText, sField, fValue) => {
  expect(parsePumpField(sText, sField)).toBe(fValue)
})
it.each([['7431', 7431], ['7.431', 7431], ['7 431', 7431], ['12a', null]])('odometer %s', (sText, iValue) => {
  expect(parseOdometer(sText)).toBe(iValue)
})
it('writes numbers the Spanish way', () => {
  expect([formatNumber(7431), formatNumber(24.5, 2), formatNumber(1.359, 3)]).toEqual(['7.431', '24,50', '1,359'])
})
