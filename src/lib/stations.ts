/* The list of stations and the position of the device. Both are used only here: the
   search and the position never leave the phone, only the chosen name is saved. */

import { ref, shallowRef } from 'vue'
import { readStationsFile, type Point, type Station, type StationsFile } from '../domain/stations'

const STATIONS_URL = `${import.meta.env.BASE_URL}estaciones.json`

export const aStations = shallowRef<Station[]>([])
export const sStationsDate = ref('')
export const sStationsState = ref<'idle' | 'loading' | 'ready' | 'failed'>('idle')

let oLoading: Promise<Station[]> | null = null
export const loadStations = (): Promise<Station[]> =>
  (oLoading ??= (async () => {
    sStationsState.value = 'loading'
    const oResponse = await fetch(STATIONS_URL)
    if (!oResponse.ok) throw new Error('No list')
    const oFile = (await oResponse.json()) as StationsFile
    aStations.value = readStationsFile(oFile)
    sStationsDate.value = oFile.updated
    sStationsState.value = 'ready'
    return aStations.value
  })().catch(() => {
    oLoading = null // the next visit to the field tries again
    sStationsState.value = 'failed'
    return []
  }))

/** Where the phone is, kept for a few minutes. */
export const oHere = shallowRef<Point | null>(null)
export const bLocationDenied = ref(false)
export const bLocating = ref(false)

export async function locate(): Promise<Point | null> {
  if (!('geolocation' in navigator)) return null
  bLocating.value = true
  try {
    const oPosition = await new Promise<GeolocationPosition>((fnResolve, fnReject) =>
      navigator.geolocation.getCurrentPosition(fnResolve, fnReject, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 120_000 }),
    )
    bLocationDenied.value = false
    oHere.value = { latitude: oPosition.coords.latitude, longitude: oPosition.coords.longitude }
    return oHere.value
  } catch (oError) {
    if ((oError as GeolocationPositionError).code === 1) bLocationDenied.value = true
    return null
  } finally {
    bLocating.value = false
  }
}

/** Only if permission was given before: opening a field must not bring up a question. */
export async function locateIfAllowed(): Promise<void> {
  try {
    const oStatus = await navigator.permissions.query({ name: 'geolocation' })
    if (oStatus.state === 'granted') await locate()
    else if (oStatus.state === 'denied') bLocationDenied.value = true
  } catch {
    /* the browser does not tell: the button is there */
  }
}
