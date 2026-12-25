/* Prices of the day, one province at a time and only when the tab is opened.

   Three places, the newest wins: the Ministry itself, the copy that GitHub refreshes several
   times a day (the Ministry is often down) and the last one kept in the device. The Ministry
   learns which province is asked for, never where the phone is. */

import { ref, shallowReactive } from 'vue'
import { mFuels, readSheet, type Fuel, type PriceSheet } from '../domain/prices'
import { idbGet, idbSet } from './idb'

const aServices = [
  'https://energia.serviciosmin.gob.es/ServiciosRestCarburantes/PreciosCarburantes/EstacionesTerrestres',
  'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres',
]
const COPY = 'https://raw.githubusercontent.com/rgbarco99/repostajes/precios'
const FRESH_MS = 25 * 60_000 // the Ministry refreshes them every half hour

interface Kept {
  sheet: PriceSheet
  askedAt: number // when the Ministry gave it; 0 for the copy
}

export const mSheets = shallowReactive(new Map<string, PriceSheet>())
export const iAsking = ref(0)
export const bServiceDown = ref(false)

export const sheetKey = (sProvince: string, sFuel: Fuel): string => `${sProvince}:${sFuel}`

const ask = async (sUrl: string, iMilliseconds: number): Promise<unknown> => {
  const oResponse = await fetch(sUrl, { headers: { Accept: 'application/json' }, credentials: 'omit', signal: AbortSignal.timeout(iMilliseconds) })
  if (!oResponse.ok) throw new Error(String(oResponse.status))
  return oResponse.json()
}

async function askService(sProvince: string, sFuel: Fuel): Promise<PriceSheet | null> {
  for (const sService of aServices) {
    try {
      const oSheet = readSheet((await ask(`${sService}/FiltroProvinciaProducto/${sProvince}/${mFuels[sFuel].product}`, 9000)) as Parameters<typeof readSheet>[0], sProvince, sFuel)
      if (oSheet.rows.length) return oSheet
    } catch {
      /* down, slow, or it does not let other pages read it: the next one */
    }
  }
  return null
}
const askCopy = async (sProvince: string, sFuel: Fuel): Promise<PriceSheet | null> => {
  try {
    return readSheet((await ask(`${COPY}/${sProvince}.json`, 9000)) as Parameters<typeof readSheet>[0], sProvince, sFuel)
  } catch {
    return null
  }
}

const mRunning = new Map<string, Promise<void>>()

/** Shows what there is at once and replaces it when something newer arrives. */
export function loadPrices(sProvince: string, sFuel: Fuel): Promise<void> {
  const sKey = sheetKey(sProvince, sFuel)
  const oRunning = mRunning.get(sKey)
  if (oRunning) return oRunning
  const put = (oSheet: PriceSheet | null | undefined): void => {
    const oShown = mSheets.get(sKey)
    if (oSheet && (!oShown || oSheet.at > oShown.at)) mSheets.set(sKey, oSheet)
  }
  const oTask = (async () => {
    iAsking.value++
    try {
      const oKept = await idbGet<Kept>(`prices:${sKey}`).catch(() => undefined)
      put(oKept?.sheet)
      if (oKept && Date.now() - oKept.askedAt < FRESH_MS) return
      const [oDirect] = await Promise.all([
        askService(sProvince, sFuel).then((oSheet) => (put(oSheet), oSheet)),
        askCopy(sProvince, sFuel).then(put),
      ])
      bServiceDown.value = !oDirect
      const oBest = mSheets.get(sKey)
      if (oBest) await idbSet(`prices:${sKey}`, { sheet: oBest, askedAt: oDirect ? Date.now() : 0 } satisfies Kept).catch(() => undefined)
    } finally {
      iAsking.value--
      mRunning.delete(sKey)
    }
  })()
  mRunning.set(sKey, oTask)
  return oTask
}
