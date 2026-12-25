/* Works out what each number in a photo is. Nothing here assumes a brand of pump or a
   position on screen: the numbers explain themselves.

   At a pump, total = litres x price per litre, always. So instead of trusting labels
   (which may be missing, cut or in another language) we look for three numbers in the
   photo that satisfy that, trying the decimal point where it could be and the digits
   the reader was unsure about. Labels and size only break ties.

   On a dashboard the odometer is the "km" figure that makes sense after the last one
   written down: that rules out the trip counter and the remaining range. */

export interface Box {
  cx: number // pixels of the analysed photo
  cy: number
  w: number
  h: number
  angle: number // degrees, clockwise
}

export interface Reading {
  text: string
  confidence: number
  box: Box
  source: 'print' | 'segment' // ordinary text or seven-segment display
  /** Less likely digits: position in text, digit and how much less likely (0..1) */
  doubts?: { index: number; char: string; ratio: number }[]
}

export type FieldName = 'total' | 'liters' | 'price' | 'odometer' | 'tripConsumption'

export interface FoundValue {
  value: number
  box: Box | null // null: worked out from the other two
}

export interface PhotoNumber {
  text: string
  value: number
  box: Box
}

export interface Deduction {
  kind: 'pump' | 'dashboard' | 'unknown'
  fields: Partial<Record<FieldName, FoundValue>>
  /** total, litres and price were all read and they match each other */
  verified: boolean
  station: string | null
  date: string | null
  numbers: PhotoNumber[] // everything that looks like a number, for correcting by hand
}

export interface Context {
  lastOdometer: number | null
  daysSinceLast: number | null
  lastPrice?: number | null // tells 19,65 L at 1,359 from 13,59 L at 1,965: same digits, same total
  today: string
}

const TYPICAL_PRICE = 1.5
const PRICE_RANGE = [0.75, 2.7]
const LITERS_RANGE = [0.5, 160]
const TOTAL_RANGE = [1, 320]

const aBrands = [
  'Ballenoil', 'Plenoil', 'Plenergy', 'Petroprix', 'Repsol', 'Campsa', 'Petronor', 'Cepsa', 'Moeve', 'Galp', 'Shell', 'BP', 'Carrefour', 'Alcampo',
  'Eroski', 'Q8', 'Avia', 'Costco', 'Disa', 'Esclatoil', 'Bonarea', 'Beroil', 'GasExpress', 'Easygas', 'Meroil', 'Valcarce', 'Tamoil', 'Esso', 'Total Energies',
]

const plain = (sText: string): string =>
  sText.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

type Label = 'total' | 'liters' | 'price'
const labelOf = (sText: string): Label | null => {
  const sPlain = plain(sText).replace(/\s/g, '')
  if (/[/7|]l(itro|t|$)|precio|p\.?v\.?p|preco|price/.test(sPlain)) return 'price'
  if (/litro|volum|^lts?\.?$|litre|suministr(ado)?$/.test(sPlain)) return 'liters'
  if (/total|importe|apagar|^eur(os?)?$|^€$|sale|amount/.test(sPlain)) return 'total'
  return null
}

const overlap = (oLeft: Box, oRight: Box): boolean =>
  Math.abs(oLeft.cx - oRight.cx) < (oLeft.w + oRight.w) / 2 * 0.75 && Math.abs(oLeft.cy - oRight.cy) < (oLeft.h + oRight.h) / 2 * 0.6

interface Candidate {
  value: number
  decimals: number
  penalty: number
  reading: Reading
}

const NUMBER_PATTERN = /\d[\d.,:]*\d|\d/g

/** Every way a piece of text can be read as a decimal number. */
function candidatesOf(oReading: Reading): Candidate[] {
  const aFound: Candidate[] = []
  for (const oMatch of oReading.text.matchAll(NUMBER_PATTERN)) {
    const sToken = oMatch[0]
    const iTokenStart = oMatch.index
    // "7431km", "x1000r/min", "21%": the unit already says it is neither euros nor litres
    if (oReading.source === 'print') {
      const sAfter = oReading.text.slice(iTokenStart + sToken.length)
      if (/^\s*(?!e(ur|$|\b)|l(itro|t|$|\b))[a-z%°º²]/i.test(sAfter) || /[a-z]$/i.test(oReading.text.slice(0, iTokenStart))) continue
    }
    const aVariants: { sText: string; fPenalty: number }[] = [{ sText: sToken, fPenalty: 0 }]
    for (const oDoubt of oReading.doubts ?? []) {
      const iAt = oDoubt.index - iTokenStart
      if (iAt < 0 || iAt >= sToken.length) continue
      aVariants.push({ sText: sToken.slice(0, iAt) + oDoubt.char + sToken.slice(iAt + 1), fPenalty: 0.35 + 0.5 * (1 - oDoubt.ratio) })
    }
    for (const { sText, fPenalty } of aVariants) {
      const sDigits = sText.replace(/\D/g, '')
      if (sDigits.length > 7) continue
      const iPoint = Math.max(sText.lastIndexOf('.'), sText.lastIndexOf(','), sText.lastIndexOf(':'))
      const iShown = iPoint < 0 ? null : sText.slice(iPoint + 1).replace(/\D/g, '').length
      for (const iDecimals of [0, 1, 2, 3]) {
        if (iDecimals >= sDigits.length && iDecimals > 0) continue
        // A display point is faint and often lost, so moving it is cheap; ignoring a visible one is not
        const fMoved = iShown === iDecimals ? 0 : iShown === null ? (iDecimals >= 2 ? 0.12 : 0.45) : 0.5
        aFound.push({ value: Number(sDigits) / 10 ** iDecimals, decimals: iDecimals, penalty: fPenalty + fMoved, reading: oReading })
      }
    }
  }
  return aFound
}

const inRange = (fValue: number, [fLow, fHigh]: number[]): boolean => fValue >= fLow && fValue <= fHigh

/** 0..1: how well a label names this box (same row on either side, or right above/below). */
function labelBonus(oBox: Box, sWanted: Label, aLabels: { sLabel: Label; oBox: Box }[]): number {
  let fBest = 0
  for (const { sLabel, oBox: oLabelBox } of aLabels) {
    const fRows = Math.abs(oLabelBox.cy - oBox.cy) / Math.max(oBox.h, oLabelBox.h)
    const fColumns = Math.abs(oLabelBox.cx - oBox.cx) / Math.max(oBox.w, oLabelBox.w)
    const fCloseness = fRows < 0.75 ? 1 - fRows * 0.6 : fColumns < 0.8 && fRows < 2.2 ? 0.7 - fRows * 0.15 : 0
    if (fCloseness > 0) fBest = sLabel === sWanted ? Math.max(fBest, fCloseness) : Math.max(fBest, 0) - 0.15
  }
  return fBest
}

interface PumpResult {
  total: FoundValue
  liters: FoundValue
  price: FoundValue
  verified: boolean
}

function solvePump(aReadings: Reading[], fUsualPrice: number): PumpResult | null {
  const aLabels = aReadings.flatMap((oReading) => {
    const sLabel = labelOf(oReading.text)
    return sLabel ? [{ sLabel, oBox: oReading.box }] : []
  })
  const aAll = aReadings.flatMap(candidatesOf)
  const fTallest = Math.max(1, ...aReadings.map((oReading) => oReading.box.h))
  const fSegmentBonus = (oItem: Candidate): number => (oItem.reading.source === 'segment' ? 0.25 : 0)
  const score = (oItem: Candidate, sLabel: Label): number =>
    oItem.reading.confidence - oItem.penalty + fSegmentBonus(oItem) + 0.5 * labelBonus(oItem.reading.box, sLabel, aLabels) + 0.4 * (oItem.reading.box.h / fTallest)

  const aPrices = aAll.filter((oItem) => oItem.decimals >= 2 && inRange(oItem.value, PRICE_RANGE)).map((oItem) => ({ ...oItem, penalty: oItem.penalty + (oItem.decimals === 3 ? 0 : 0.35) }))
  const aLiters = aAll.filter((oItem) => oItem.decimals >= 2 && inRange(oItem.value, LITERS_RANGE)).map((oItem) => ({ ...oItem, penalty: oItem.penalty + (oItem.decimals === 2 ? 0 : 0.2) }))
  const aTotals = aAll.filter((oItem) => oItem.decimals !== 1 && oItem.decimals !== 3 && inRange(oItem.value, TOTAL_RANGE))

  // 1. Three numbers that multiply
  let oBest: { fScore: number; oTotal: Candidate; oLiters: Candidate; oPrice: Candidate } | null = null
  for (const oPrice of aPrices) {
    for (const oLiters of aLiters) {
      if (overlap(oPrice.reading.box, oLiters.reading.box)) continue
      const fExpected = oPrice.value * oLiters.value
      // Rounding of the three figures on screen
      const fTolerance = 0.012 + 0.005 * oPrice.value + 0.0005 * oLiters.value
      for (const oTotal of aTotals) {
        const fMiss = Math.abs(oTotal.value - fExpected)
        if (fMiss > fTolerance || overlap(oTotal.reading.box, oLiters.reading.box) || overlap(oTotal.reading.box, oPrice.reading.box)) continue
        // Pumps show the price smaller than the litres, and it changes little from one visit to the next
        const fSize = oPrice.reading.box.h < oLiters.reading.box.h * 0.95 ? 0.15 : 0
        const fPriceJump = Math.min(0.6, 1.5 * Math.abs(oPrice.value / fUsualPrice - 1))
        const fScore = score(oPrice, 'price') + score(oLiters, 'liters') + score(oTotal, 'total') + fSize - fPriceJump - (fMiss / fTolerance) * 0.2
        if (!oBest || fScore > oBest.fScore) oBest = { fScore, oTotal, oLiters, oPrice }
      }
    }
  }
  if (oBest && oBest.fScore > 1.6) {
    const found = (oItem: Candidate): FoundValue => ({ value: oItem.value, box: oItem.reading.box })
    return { total: found(oBest.oTotal), liters: found(oBest.oLiters), price: found(oBest.oPrice), verified: true }
  }

  // 2. Two of them, named by a label: the third is arithmetic
  const pick = (aItems: Candidate[], sLabel: Label): { oItem: Candidate; fScore: number } | null => {
    const aScored = aItems
      .filter((oItem) => labelBonus(oItem.reading.box, sLabel, aLabels) > 0.25 && oItem.penalty < 0.35)
      .map((oItem) => ({ oItem, fScore: score(oItem, sLabel) }))
      .sort((oLeft, oRight) => oRight.fScore - oLeft.fScore)
    return aScored[0] ?? null
  }
  const oPrice = pick(aPrices, 'price')?.oItem ?? aPrices.filter((oItem) => oItem.decimals === 3 && oItem.penalty < 0.2 && oItem.reading.confidence > 0.85)[0]
  const oLiters = pick(aLiters.filter((oItem) => oItem.decimals === 2), 'liters')?.oItem
  const oTotal = pick(aTotals.filter((oItem) => oItem.decimals === 2), 'total')?.oItem
  const found = (oItem: Candidate): FoundValue => ({ value: oItem.value, box: oItem.reading.box })
  const worked = (fValue: number, iDecimals: number): FoundValue => ({ value: Math.round(fValue * 10 ** iDecimals) / 10 ** iDecimals, box: null })
  if (oTotal && oPrice && !overlap(oTotal.reading.box, oPrice.reading.box) && inRange(oTotal.value / oPrice.value, LITERS_RANGE)) {
    return { total: found(oTotal), price: found(oPrice), liters: worked(oTotal.value / oPrice.value, 2), verified: false }
  }
  if (oLiters && oPrice && !overlap(oLiters.reading.box, oPrice.reading.box)) {
    return { liters: found(oLiters), price: found(oPrice), total: worked(oLiters.value * oPrice.value, 2), verified: false }
  }
  if (oTotal && oLiters && !overlap(oTotal.reading.box, oLiters.reading.box) && inRange(oTotal.value / oLiters.value, PRICE_RANGE)) {
    return { total: found(oTotal), liters: found(oLiters), price: worked(oTotal.value / oLiters.value, 3), verified: false }
  }
  return null
}

/** Text whose unit was detected as a separate box: "7431" next to "km". */
function withNeighbour(oReading: Reading, aReadings: Reading[]): string {
  const { box: oBox } = oReading
  const oNext = aReadings.find(
    (oOther) =>
      oOther !== oReading &&
      Math.abs(oOther.box.cy - oBox.cy) < oBox.h * 0.7 &&
      oOther.box.cx > oBox.cx &&
      oOther.box.cx - oOther.box.w / 2 - (oBox.cx + oBox.w / 2) < oBox.h * 1.2,
  )
  return oNext ? `${oReading.text} ${oNext.text}` : oReading.text
}

function solveDashboard(aReadings: Reading[], oContext: Context): Pick<Deduction, 'fields'> & { bLooksLikeOne: boolean } {
  const oFields: Deduction['fields'] = {}
  let bLooksLikeOne = aReadings.some((oReading) => /r\/min|rpm|km\/h|\bready\b|\bodo\b|\btrip\b|l\/100|autonom|reinicio/i.test(plain(oReading.text)))
  let fBestOdometer = 0.9
  const { lastOdometer: iLast, daysSinceLast: iDays } = oContext

  for (const oReading of aReadings) {
    const sText = withNeighbour(oReading, aReadings)
    const oConsumption = /(\d{1,2})[.,](\d)\s*(?:[l1i|]\s*\/?|\/)\s*100/i.exec(sText)
    if (oConsumption && !oFields.tripConsumption) {
      const fValue = Number(`${oConsumption[1]}.${oConsumption[2]}`)
      if (fValue >= 1.5 && fValue <= 25) oFields.tripConsumption = { value: fValue, box: oReading.box }
    }
    for (const oMatch of oReading.text.matchAll(/\d[\d.,\s]*\d|\d/g)) {
      const sToken = oMatch[0].trim()
      if (/[.,]\d$/.test(sToken)) continue // one decimal: trip counter
      const sDigits = sToken.replace(/\D/g, '')
      if (sDigits.length < 1 || sDigits.length > 6) continue
      const iValue = Number(sDigits)
      const sAfter = sText.slice(oMatch.index + oMatch[0].length)
      const bKm = /^\s*km(?!h|\s*\/\s*h)/i.test(sAfter)
      if (bKm) bLooksLikeOne = true
      const bOdo = aReadings.some((oOther) => /\bodo\b|total/i.test(oOther.text) && Math.abs(oOther.box.cy - oReading.box.cy) < oReading.box.h * 1.6)
      let fScore = oReading.confidence * 0.5 + (bKm ? 1 : 0) + (bOdo ? 0.6 : 0) + (sDigits.length >= 4 ? 0.3 : 0)
      if (iLast !== null) {
        const iFarthest = iLast + Math.max(1500, (iDays ?? 30) * 150)
        // Out of range but with its "km" and long enough: better shown with a warning than ignored
        fScore += iValue >= iLast && iValue <= iFarthest ? 1.2 : bKm && sDigits.length >= 4 ? -0.7 : -1.6
      } else if (sDigits.length < 3) fScore -= 1
      if (fScore > fBestOdometer && (bKm || iLast !== null || bOdo)) {
        fBestOdometer = fScore
        oFields.odometer = { value: iValue, box: oReading.box }
      }
    }
  }
  return { fields: oFields, bLooksLikeOne }
}

function findStation(aReadings: Reading[]): string | null {
  const aTexts = aReadings.filter((oReading) => oReading.confidence > 0.7).map((oReading) => plain(oReading.text).replace(/[^a-z0-9]/g, ''))
  for (const sBrand of aBrands) {
    const sPlain = plain(sBrand).replace(/\s/g, '')
    // Two-letter brands only count when they are the whole text
    if (aTexts.some((sText) => (sPlain.length <= 3 ? sText === sPlain : sText.includes(sPlain)))) return sBrand
  }
  return null
}

/** Date printed on a receipt. */
function findDate(aReadings: Reading[], sToday: string): string | null {
  for (const oReading of aReadings) {
    const oMatch = /(\d{2})[/.-](\d{2})[/.-](20\d{2}|\d{2})(?!\d)/.exec(oReading.text)
    if (!oMatch) continue
    const [, sDay, sMonth, sYear] = oMatch
    const sDate = `${sYear.length === 2 ? `20${sYear}` : sYear}-${sMonth}-${sDay}`
    const dDate = new Date(`${sDate}T12:00:00`)
    const iAge = (new Date(`${sToday}T12:00:00`).getTime() - dDate.getTime()) / 86_400_000
    if (!Number.isNaN(iAge) && iAge >= 0 && iAge < 800) return sDate
  }
  return null
}

function listNumbers(aReadings: Reading[]): PhotoNumber[] {
  const aNumbers: PhotoNumber[] = []
  for (const oReading of [...aReadings].sort((oLeft, oRight) => oRight.confidence - oLeft.confidence)) {
    const aTokens = oReading.text.match(/\d[\d.,]*\d|\d/g)
    if (!aTokens || oReading.confidence < 0.5) continue
    const sToken = aTokens.sort((sLeft, sRight) => sRight.length - sLeft.length)[0]
    if (sToken.replace(/\D/g, '').length < 2 || aNumbers.some((oItem) => overlap(oItem.box, oReading.box))) continue
    aNumbers.push({ text: sToken, value: Number(sToken.replace(',', '.')), box: oReading.box })
  }
  return aNumbers
}

export function deduce(aReadings: Reading[], oContext: Context): Deduction {
  const oPump = solvePump(aReadings, oContext.lastPrice ?? TYPICAL_PRICE)
  const oDashboard = solveDashboard(aReadings, oContext)
  const oCommon = { station: findStation(aReadings), date: findDate(aReadings, oContext.today), numbers: listNumbers(aReadings) }
  // Figures read from a dashboard could multiply by pure chance
  if (oPump && !(oDashboard.bLooksLikeOne && (!oPump.verified || oDashboard.fields.odometer || oDashboard.fields.tripConsumption))) {
    const { verified: bVerified, ...oFields } = oPump
    return { kind: 'pump', fields: oFields, verified: bVerified, ...oCommon }
  }
  if (oDashboard.bLooksLikeOne) return { kind: 'dashboard', fields: oDashboard.fields, verified: false, ...oCommon, date: null }
  return { kind: 'unknown', fields: {}, verified: false, ...oCommon }
}

/** Do the three figures written on the form match each other? */
export const pumpMatches = (fTotal: number, fLiters: number, fPrice: number): boolean =>
  Math.abs(fLiters * fPrice - fTotal) <= 0.012 + 0.005 * fPrice + 0.0005 * fLiters
