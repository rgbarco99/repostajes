/** One stop at the pump. */
export interface Refuel {
  id: string
  date: string // YYYY-MM-DD
  total: number // euros paid
  liters: number
  price: number // euros per litre, as shown on the pump (3 decimals)
  odometer: number | null // km on the dashboard, null when it was not written down
  full: boolean // tank filled to the top: only these allow a real consumption figure
  station: string
  tripConsumption: number | null // L/100km the car itself was showing
  notes: string
  updatedAt: string // ISO, decides which copy wins when two devices change the same record
}

export interface Settings {
  carName: string
  tankLiters: number
  updatedAt: string
}

/** Everything the app stores. It is encrypted as a whole before leaving the device. */
export interface DataDoc {
  v: 1
  refuels: Refuel[]
  deleted: Record<string, string> // id -> when, so an old copy on another device never brings it back
  settings: Settings
}

export type Op =
  | { kind: 'upsert'; refuel: Refuel }
  | { kind: 'delete'; id: string; at: string }
  | { kind: 'settings'; settings: Settings }

const EPOCH = '1970-01-01T00:00:00.000Z'

export const emptyDoc = (): DataDoc => ({
  v: 1,
  refuels: [],
  deleted: {},
  settings: { carName: 'Mi coche', tankLiters: 36, updatedAt: EPOCH },
})

const round = (fValue: number, iDecimals: number): number => {
  const iFactor = 10 ** iDecimals
  return Math.round((fValue + Number.EPSILON) * iFactor) / iFactor
}
export const round2 = (fValue: number): number => round(fValue, 2)
export const round3 = (fValue: number): number => round(fValue, 3)

/** Newest first; same day: the higher odometer first, then the last one written. */
export const compareNewestFirst = (oLeft: Refuel, oRight: Refuel): number =>
  oRight.date.localeCompare(oLeft.date) ||
  (oRight.odometer ?? 0) - (oLeft.odometer ?? 0) ||
  oRight.updatedAt.localeCompare(oLeft.updatedAt)

/** Applies one change; an operation older than what is already there changes nothing. */
export function applyOp(oDoc: DataDoc, oOp: Op): DataDoc {
  if (oOp.kind === 'settings') {
    return oOp.settings.updatedAt >= oDoc.settings.updatedAt ? { ...oDoc, settings: oOp.settings } : oDoc
  }
  if (oOp.kind === 'delete') {
    const oCurrent = oDoc.refuels.find((oRefuel) => oRefuel.id === oOp.id)
    if (oCurrent && oCurrent.updatedAt > oOp.at) return oDoc
    return {
      ...oDoc,
      refuels: oDoc.refuels.filter((oRefuel) => oRefuel.id !== oOp.id),
      deleted: { ...oDoc.deleted, [oOp.id]: oOp.at },
    }
  }
  const oNew = oOp.refuel
  const sDeletedAt = oDoc.deleted[oNew.id]
  if (sDeletedAt && sDeletedAt >= oNew.updatedAt) return oDoc
  const oCurrent = oDoc.refuels.find((oRefuel) => oRefuel.id === oNew.id)
  if (oCurrent && oCurrent.updatedAt > oNew.updatedAt) return oDoc
  const mDeleted = { ...oDoc.deleted }
  delete mDeleted[oNew.id]
  return {
    ...oDoc,
    deleted: mDeleted,
    refuels: [...oDoc.refuels.filter((oRefuel) => oRefuel.id !== oNew.id), oNew].sort(compareNewestFirst),
  }
}

export const applyOps = (oDoc: DataDoc, aOps: Op[]): DataDoc => aOps.reduce(applyOp, oDoc)

const isDate = (vValue: unknown): vValue is string => typeof vValue === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(vValue)
const toNumber = (vValue: unknown): number | null =>
  typeof vValue === 'number' && Number.isFinite(vValue) ? vValue : null

/** Accepts a record from a file or an older version of the app; null when it lacks the essentials. */
export function parseRefuel(oRaw: Partial<Refuel>, sNow: string): Refuel | null {
  const fTotal = toNumber(oRaw.total)
  const fLiters = toNumber(oRaw.liters)
  if (!isDate(oRaw.date) || !fTotal || !fLiters || fTotal <= 0 || fLiters <= 0) return null
  return {
    id: typeof oRaw.id === 'string' && oRaw.id ? oRaw.id : crypto.randomUUID(),
    date: oRaw.date,
    total: round2(fTotal),
    liters: round2(fLiters),
    price: round3(toNumber(oRaw.price) ?? fTotal / fLiters),
    odometer: toNumber(oRaw.odometer),
    full: oRaw.full === true,
    station: typeof oRaw.station === 'string' ? oRaw.station : '',
    tripConsumption: toNumber(oRaw.tripConsumption),
    notes: typeof oRaw.notes === 'string' ? oRaw.notes : '',
    updatedAt: typeof oRaw.updatedAt === 'string' ? oRaw.updatedAt : sNow,
  }
}

export function parseDoc(oRaw: Partial<DataDoc>): DataDoc {
  const oEmpty = emptyDoc()
  const sNow = new Date().toISOString()
  return {
    v: 1,
    refuels: (oRaw.refuels ?? [])
      .map((oRefuel) => parseRefuel(oRefuel, sNow))
      .filter((oRefuel): oRefuel is Refuel => oRefuel !== null)
      .sort(compareNewestFirst),
    deleted: oRaw.deleted ?? {},
    settings: { ...oEmpty.settings, ...oRaw.settings },
  }
}
