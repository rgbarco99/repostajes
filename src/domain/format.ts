/* Spanish number and date formats. Formatters are created once: Intl is slow to build. */

const buildNumber = (iDecimals: number) =>
  new Intl.NumberFormat('es-ES', { minimumFractionDigits: iDecimals, maximumFractionDigits: iDecimals, useGrouping: 'always' })
const aFormatters = [0, 1, 2, 3].map(buildNumber)

export const formatNumber = (fValue: number, iDecimals = 0): string => aFormatters[iDecimals].format(fValue)
export const formatEuro = (fValue: number, iDecimals = 2): string => `${formatNumber(fValue, iDecimals)} €`

/** Noon avoids the day changing with the time zone. */
export const parseDay = (sDate: string): Date => new Date(`${sDate}T12:00:00`)
export const DAY_MS = 86_400_000
export const daysBetween = (sFrom: string, sTo: string): number =>
  Math.round((parseDay(sTo).getTime() - parseDay(sFrom).getTime()) / DAY_MS)

export const toDayString = (dDate: Date): string => {
  const sMonth = String(dDate.getMonth() + 1).padStart(2, '0')
  return `${dDate.getFullYear()}-${sMonth}-${String(dDate.getDate()).padStart(2, '0')}`
}

const oDayMonth = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' })
const oMonthShort = new Intl.DateTimeFormat('es-ES', { month: 'short' })
const oMonthLong = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' })
const oLongDay = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })

const clean = (sText: string): string => sText.replace('.', '').replace('sept', 'sep')

/** "23 dic", and "25 nov 25" for other years. */
export function formatDay(sDate: string, iCurrentYear = new Date().getFullYear()): string {
  const dDate = parseDay(sDate)
  const sDay = clean(oDayMonth.format(dDate))
  return dDate.getFullYear() === iCurrentYear ? sDay : `${sDay} ${String(dDate.getFullYear()).slice(2)}`
}
export const formatLongDay = (sDate: string): string => oLongDay.format(parseDay(sDate))
export const formatMonthShort = (sMonth: string): string => clean(oMonthShort.format(parseDay(`${sMonth}-15`)))
export const formatMonthLong = (sMonth: string): string => oMonthLong.format(parseDay(`${sMonth}-15`))

/** Reads what a person types: "26,70", "26.70", "1.234,5", "7 431". */
export function parseTyped(sText: string): number | null {
  let sClean = sText.replace(/[\s€]/g, '')
  if (!sClean) return null
  if (sClean.includes(',')) sClean = sClean.replace(/\./g, '').replace(',', '.')
  const fValue = Number(sClean)
  return Number.isFinite(fValue) && fValue >= 0 ? fValue : null
}

/** On a pump keypad nobody types the comma: 2670 is 26,70 and 1359 is 1,359. */
export function parsePumpField(sText: string, sField: 'total' | 'liters' | 'price'): number | null {
  const fValue = parseTyped(sText)
  if (fValue === null) return null
  if (/^\d+$/.test(sText.trim())) {
    if (sField === 'price' && fValue >= 100) return fValue / 10 ** (sText.trim().length - 1)
    if (sField === 'total' && fValue > 400) return fValue / 100
    if (sField === 'liters' && fValue > 200) return fValue / 100
  }
  return fValue
}

/** Odometers have no decimals: "7.431" is seven thousand, not seven point four. */
export function parseOdometer(sText: string): number | null {
  const sDigits = sText.replace(/[\s.]/g, '').replace(/,\d$/, '')
  return /^\d{1,7}$/.test(sDigits) ? Number(sDigits) : null
}
