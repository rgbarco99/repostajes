<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import HoldButton from './HoldButton.vue'
import PhotoStrip, { type PhotoItem, type PhotoSource } from './PhotoStrip.vue'
import StationField from './StationField.vue'
import { pumpMatches, type Deduction, type FieldName } from '../domain/deduce'
import { daysBetween, formatDay, formatNumber, parseOdometer, parsePumpField, parseTyped, toDayString } from '../domain/format'
import { formatDistance, stationAt, type Point } from '../domain/stations'
import { chronological } from '../domain/stats'
import { round2, round3, type Refuel } from '../domain/types'
import { readPhotoInfo, type PhotoInfo } from '../lib/exif'
import { loadStations, locate } from '../lib/stations'
import { readPhoto } from '../ocr/client'
import { reducedMotion, tick } from '../motion/spring'

type PumpField = 'total' | 'liters' | 'price'
const aPumpFields: { name: PumpField; label: string; unit: string; decimals: number }[] = [
  { name: 'total', label: 'Total', unit: '€', decimals: 2 },
  { name: 'liters', label: 'Litros', unit: 'L', decimals: 2 },
  { name: 'price', label: 'Precio', unit: '€/L', decimals: 3 },
]

const oProps = defineProps<{ refuel: Refuel | null; refuels: Refuel[]; station?: string }>()
const oEmit = defineEmits<{ save: [oRefuel: Refuel]; remove: [sId: string] }>()

const sToday = toDayString(new Date())
const { refuel: oInitial } = oProps
const show = (fValue: number | null | undefined, iDecimals: number): string => (fValue === null || fValue === undefined ? '' : formatNumber(fValue, iDecimals))

const oForm = reactive({
  total: show(oInitial?.total, 2),
  liters: show(oInitial?.liters, 2),
  price: show(oInitial?.price, 3),
  odometer: show(oInitial?.odometer, 0),
  date: oInitial?.date ?? sToday,
  station: oInitial?.station ?? oProps.station ?? '',
  full: oInitial?.full ?? true,
  tripConsumption: show(oInitial?.tripConsumption, 1),
  notes: oInitial?.notes ?? '',
})
const sError = ref('')
const bShowMore = ref(!!(oInitial?.tripConsumption || oInitial?.notes))

/* --- Total, litres and price: two give the third ------------------------------------- */

const oWorkedOut = ref<PumpField | null>(null) // the figure nobody typed
const aTouched = ref<PumpField[]>([])
const oValues = computed(() => ({
  total: parsePumpField(oForm.total, 'total'),
  liters: parsePumpField(oForm.liters, 'liters'),
  price: parsePumpField(oForm.price, 'price'),
}))

const solve = (sField: PumpField): number | null => {
  const { total: fTotal, liters: fLiters, price: fPrice } = oValues.value
  if (sField === 'total') return fLiters && fPrice ? round2(fLiters * fPrice) : null
  if (sField === 'liters') return fTotal && fPrice ? round2(fTotal / fPrice) : null
  return fTotal && fLiters ? round3(fTotal / fLiters) : null
}
const decimalsOf = (sField: PumpField): number => (sField === 'price' ? 3 : 2)

const onPumpInput = (sField: PumpField): void => {
  sError.value = ''
  aTouched.value = [...aTouched.value.filter((sOther) => sOther !== sField), sField]
  if (oWorkedOut.value === sField) oWorkedOut.value = null
  const sThird = oWorkedOut.value ?? aPumpFields.map((oField) => oField.name).find((sName) => !oForm[sName].trim()) ?? null
  if (!sThird || sThird === sField) return
  const fResult = solve(sThird)
  oWorkedOut.value = fResult === null ? null : sThird
  oForm[sThird] = fResult === null ? '' : formatNumber(fResult, decimalsOf(sThird))
}
const onPumpBlur = (sField: PumpField): void => {
  const fValue = oValues.value[sField]
  if (fValue !== null) oForm[sField] = formatNumber(fValue, decimalsOf(sField))
}

const oCheck = computed(() => {
  const { total: fTotal, liters: fLiters, price: fPrice } = oValues.value
  if (!fTotal || !fLiters || !fPrice) return null
  const bMatches = pumpMatches(fTotal, fLiters, fPrice)
  return { matches: bMatches, text: `${formatNumber(fLiters, 2)} L a ${formatNumber(fPrice, 3)} € son ${formatNumber(fLiters * fPrice, 2)} €` }
})
const fixTotal = (): void => {
  oForm.total = formatNumber(solve('total') ?? 0, 2)
}

/* --- Odometer ------------------------------------------------------------------------- */

const aOthers = computed(() => chronological(oProps.refuels.filter((oItem) => oItem.id !== oInitial?.id)))
const oPrevious = computed(() => aOthers.value.filter((oItem) => oItem.date <= oForm.date).at(-1) ?? null)
const oPreviousReading = computed(() => aOthers.value.filter((oItem) => oItem.date <= oForm.date && oItem.odometer !== null).at(-1) ?? null)
const iOdometer = computed(() => parseOdometer(oForm.odometer))
const oOdometerHint = computed(() => {
  const oReading = oPreviousReading.value
  if (!oReading) return { warn: false, text: 'Con los km de dos llenos seguidos sale el consumo real.' }
  const sReading = `${formatNumber(oReading.odometer as number)} km del ${formatDay(oReading.date)}`
  if (iOdometer.value === null) return { warn: false, text: `La última vez, ${sReading}.` }
  const km = iOdometer.value - (oReading.odometer as number)
  if (km < 0) return { warn: true, text: `Son menos que los ${sReading}. Revísalo.` }
  const fLiters = oValues.value.liters
  const bMeasures = oForm.full && oReading.full && oPrevious.value?.id === oReading.id && fLiters && km > 0
  return { warn: false, text: `${formatNumber(km)} km desde el ${formatDay(oReading.date)}${bMeasures ? `, a ${formatNumber(((fLiters as number) / km) * 100, 2)} L/100 km` : ''}.` }
})

const oTwin = computed(() =>
  oInitial ? null : (aOthers.value.find((oItem) => oItem.date === oForm.date && oItem.total === oValues.value.total) ??
    aOthers.value.find((oItem) => oItem.total === oValues.value.total && oItem.liters === oValues.value.liters && Math.abs(daysBetween(oItem.date, oForm.date)) < 10) ?? null),
)

const aStations = computed(() => [...new Set([...aOthers.value].reverse().map((oItem) => oItem.station).filter(Boolean))])

/* --- Station: from the place of the photo, or from where the phone is -------------------- */

const oPhotoPlace = ref<Point | null>(null)
const sStationHint = ref('')
const bStationByHand = ref(!!oForm.station)
let sPhotoBrand: string | null = null

const onStationTyped = (): void => {
  bStationByHand.value = true
  sStationHint.value = ''
}

async function placeStation(oPlace: Point, sFrom: 'photo' | 'here'): Promise<void> {
  const oFound = stationAt(await loadStations(), oPlace, { brand: sPhotoBrand, usedLabels: aStations.value })
  if (bStationByHand.value) return
  if (!oFound) {
    sStationHint.value = sFrom === 'photo' ? 'No hay ninguna gasolinera donde se hizo la foto. Búscala por nombre.' : 'No hay ninguna gasolinera donde estás. Búscala por nombre.'
    return
  }
  oForm.station = oFound.station.label
  sStationHint.value = `${sFrom === 'photo' ? 'Por la ubicación de la foto' : 'Por tu ubicación'}, a ${formatDistance(oFound.km)}. Si no es esta, cámbiala.`
  await nextTick()
  if (!reducedMotion()) oRoot.value?.querySelector('[data-field=station]')?.animate([{ backgroundColor: 'var(--fuel)' }, {}], { duration: 700, easing: 'ease-out' })
}

const JUST_TAKEN_MS = 15 * 60_000
const bIPhone = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

async function findStation(oInfo: PhotoInfo, sSource: PhotoSource): Promise<void> {
  if (bStationByHand.value) return
  if (oInfo.place) {
    oPhotoPlace.value = oInfo.place
    return placeStation(oInfo.place, 'photo')
  }
  // Phones remove the place from photos taken inside a web page, but then the phone is still there
  const bJustTaken = oInfo.taken !== null && Math.abs(Date.now() - oInfo.taken.getTime()) < JUST_TAKEN_MS
  if (sSource === 'camera' || bJustTaken) {
    const oPlace = await locate()
    if (oPlace) return placeStation(oPlace, 'here')
    if (!bStationByHand.value && !oForm.station) sStationHint.value = 'Sin permiso de ubicación. Búscala por nombre.'
    return
  }
  if (!oPhotoPlace.value && !oForm.station) {
    sStationHint.value = bIPhone ? 'La foto no trae ubicación. Al elegirla, toca Opciones y activa Ubicación.' : 'La foto no trae ubicación. Búscala por nombre.'
  }
}

/* --- Photos --------------------------------------------------------------------------- */

const aPhotos = ref<PhotoItem[]>([])
const oStrip = ref<InstanceType<typeof PhotoStrip>>()
const oRoot = ref<HTMLFormElement>()
const aNumbers = ref<{ text: string; value: number }[]>([])
const sFocused = ref<PumpField | 'odometer' | null>(null)
let iNextPhoto = 0

const aFieldNames: Record<FieldName, string> = { total: 'total', liters: 'litros', price: 'precio', odometer: 'km', tripConsumption: 'consumo del ordenador' }

const inputOf = (sField: FieldName): HTMLElement | null => oRoot.value?.querySelector<HTMLElement>(`[data-field="${sField}"]`) ?? null

/** The number leaves the photo and lands on its field, so it is clear where it came from. */
async function fly(oFrom: DOMRect | null, sField: FieldName, sText: string): Promise<void> {
  const oInput = inputOf(sField)
  if (!oFrom || !oInput || reducedMotion()) return
  const oTo = oInput.getBoundingClientRect()
  // Under the save button or out of sight: there is nothing to follow
  if (oTo.bottom > window.innerHeight - 90) return
  const oChip = document.createElement('span')
  oChip.className = 'flying-number'
  oChip.textContent = sText
  oRoot.value!.closest('dialog')!.append(oChip)
  const oSize = oChip.getBoundingClientRect()
  const oStart = { x: oFrom.left + oFrom.width / 2 - oSize.width / 2, y: oFrom.top + oFrom.height / 2 - oSize.height / 2 }
  const oEnd = { x: oTo.left + 10, y: oTo.top + oTo.height / 2 - oSize.height / 2 }
  const fScale = Math.max(0.5, oFrom.height / oSize.height)
  // Speed differs in each axis: the path is an arc
  const aFrames = Array.from({ length: 21 }, (_, iIndex) => {
    const fTime = iIndex / 20
    const fAcross = 1 - (1 - fTime) ** 3
    const fDown = fTime ** 2.2
    return {
      transform: `translate(${oStart.x + (oEnd.x - oStart.x) * fAcross}px, ${oStart.y + (oEnd.y - oStart.y) * fDown - Math.sin(Math.PI * fTime) * 26}px) scale(${fScale + (1 - fScale) * fTime})`,
      opacity: fTime > 0.92 ? 0 : 1,
    }
  })
  await oChip.animate(aFrames, { duration: 620, fill: 'both' }).finished.catch(() => undefined)
  oChip.remove()
}

const mSetters: Record<FieldName, (fValue: number) => string> = {
  total: (fValue) => (oForm.total = formatNumber(fValue, 2)),
  liters: (fValue) => (oForm.liters = formatNumber(fValue, 2)),
  price: (fValue) => (oForm.price = formatNumber(fValue, 3)),
  odometer: (fValue) => (oForm.odometer = formatNumber(fValue)),
  tripConsumption: (fValue) => {
    bShowMore.value = true
    return (oForm.tripConsumption = formatNumber(fValue, 1))
  },
}

async function land(sField: FieldName, fValue: number): Promise<void> {
  mSetters[sField](fValue)
  await nextTick()
  if (!reducedMotion()) inputOf(sField)?.animate([{ backgroundColor: 'var(--fuel)' }, {}], { duration: 700, easing: 'ease-out' })
}

const describe = (oResult: Deduction): string => {
  const aFound = (Object.keys(oResult.fields) as FieldName[]).filter((sField) => oResult.fields[sField]?.box)
  if (!aFound.length) return 'No encuentro los datos. Escríbelos o prueba con otra foto.'
  const sList = aFound.map((sField) => aFieldNames[sField]).join(', ').replace(/, ([^,]*)$/, ' y $1')
  return `Leído: ${sList}`
}

async function addPhoto(oFile: File, sSource: PhotoSource): Promise<void> {
  const oPhoto: PhotoItem = { id: ++iNextPhoto, url: URL.createObjectURL(oFile), state: 'reading', width: 0, height: 0, boxes: [], hits: [], message: 'Leyendo…' }
  aPhotos.value.push(oPhoto)
  const oLive = aPhotos.value.find((oItem) => oItem.id === oPhoto.id) as PhotoItem
  const oReading = oPreviousReading.value
  const oInfoReading = readPhotoInfo(oFile)
  // The place does not wait for the figures
  void oInfoReading.then((oInfo) => findStation(oInfo, sSource))
  try {
    const [{ day: sDay }, oRead] = await Promise.all([
      oInfoReading,
      readPhoto(
        oFile,
        { lastOdometer: oReading?.odometer ?? null, daysSinceLast: oReading ? Math.max(1, daysBetween(oReading.date, sToday)) : null, lastPrice: oPrevious.value?.price ?? null, today: sToday },
        (aBoxes, iWidth, iHeight) => Object.assign(oLive, { boxes: aBoxes, width: iWidth, height: iHeight }),
      ),
    ])
    if (!aPhotos.value.includes(oLive)) return // removed while it was being read
    const { result: oResult } = oRead
    const aEntries = (Object.entries(oResult.fields) as [FieldName, { value: number; box: PhotoItem['hits'][number] | null }][]).filter(([, oFound]) => oFound)
    Object.assign(oLive, { state: aEntries.length ? 'done' : 'failed', width: oRead.width, height: oRead.height, hits: aEntries.flatMap(([, oFound]) => (oFound.box ? [oFound.box] : [])), message: describe(oResult) })
    aNumbers.value = [...oResult.numbers.map((oNumber) => ({ text: oNumber.text, value: oNumber.value })), ...aNumbers.value].slice(0, 12)
    if (!oInitial) {
      const sTaken = oResult.date ?? sDay
      if (sTaken && sTaken <= sToday) oForm.date = sTaken
    }
    if (oResult.station) {
      sPhotoBrand = oResult.station
      if (oPhotoPlace.value) void placeStation(oPhotoPlace.value, 'photo')
      else if (!oForm.station) oForm.station = aStations.value.find((sLabel) => sLabel.startsWith(oResult.station as string)) ?? oResult.station
    }
    if (oResult.kind === 'pump') {
      const oComputed = aEntries.find(([, oFound]) => !oFound.box)
      oWorkedOut.value = (oComputed?.[0] as PumpField | undefined) ?? null
    }
    if (oResult.fields.tripConsumption) bShowMore.value = true
    await nextTick()
    await Promise.all(
      aEntries.map(async ([sField, oFound], iIndex) => {
        await new Promise((fnResolve) => setTimeout(fnResolve, reducedMotion() ? 0 : 260 + iIndex * 110))
        await fly(oFound.box ? (oStrip.value?.boxOnScreen(oLive.id, oFound.box) ?? null) : null, sField, formatNumber(oFound.value, sField === 'price' ? 3 : sField === 'odometer' ? 0 : sField === 'tripConsumption' ? 1 : 2))
        await land(sField, oFound.value)
        tick(6)
      }),
    )
  } catch (oError) {
    Object.assign(oLive, { state: 'failed', message: oError instanceof Error && oError.message ? oError.message : 'No se puede leer esta foto.' })
  }
}
const addPhotos = (aFiles: File[], sSource: PhotoSource): void => aFiles.slice(0, 4).forEach((oFile) => void addPhoto(oFile, sSource))
const removePhoto = (iId: number): void => {
  const oPhoto = aPhotos.value.find((oItem) => oItem.id === iId)
  if (oPhoto) URL.revokeObjectURL(oPhoto.url)
  aPhotos.value = aPhotos.value.filter((oItem) => oItem.id !== iId)
  if (aPhotos.value.length) return
  aNumbers.value = []
  oPhotoPlace.value = null
}
onBeforeUnmount(() => aPhotos.value.forEach((oPhoto) => URL.revokeObjectURL(oPhoto.url)))

/* Screenshots pasted on a computer */
const onPaste = (oEvent: ClipboardEvent): void => {
  const aFiles = [...(oEvent.clipboardData?.files ?? [])].filter((oFile) => oFile.type.startsWith('image/'))
  if (!aFiles.length) return
  oEvent.preventDefault()
  addPhotos(aFiles, 'library')
}

/** Any number of the photo, to fix by hand what was read wrong. */
const usePhotoNumber = (oNumber: { text: string; value: number }): void => {
  const sField = sFocused.value
  if (!sField) return
  if (sField === 'odometer') {
    oForm.odometer = formatNumber(parseOdometer(oNumber.text) ?? Math.round(oNumber.value))
    return
  }
  oForm[sField] = formatNumber(parsePumpField(oNumber.text, sField) ?? oNumber.value, decimalsOf(sField))
  onPumpInput(sField)
}

/* --- Saving --------------------------------------------------------------------------- */

watch(() => [oForm.date, oForm.odometer], () => (sError.value = ''))

const submit = (): void => {
  const { total: fTotal, liters: fLiters } = oValues.value
  const fPrice = oValues.value.price ?? solve('price')
  if (!fTotal || !fLiters || !fPrice) {
    sError.value = 'Faltan datos: con dos de total, litros y precio basta.'
    inputOf(!fTotal ? 'total' : !fLiters ? 'liters' : 'price')?.focus()
    return
  }
  if (!oForm.date || oForm.date > sToday) {
    sError.value = 'La fecha no puede ser futura.'
    return
  }
  if (oForm.odometer.trim() && iOdometer.value === null) {
    sError.value = 'Los km tienen que ser un número entero.'
    inputOf('odometer')?.focus()
    return
  }
  oEmit('save', {
    id: oInitial?.id ?? crypto.randomUUID(),
    date: oForm.date,
    total: round2(fTotal),
    liters: round2(fLiters),
    price: round3(fPrice),
    odometer: iOdometer.value,
    full: oForm.full,
    station: oForm.station.trim(),
    tripConsumption: parseTyped(oForm.tripConsumption),
    notes: oForm.notes.trim(),
    updatedAt: '',
  })
}
</script>

<template>
  <form ref="oRoot" class="form" novalidate autocomplete="off" @submit.prevent="submit" @paste="onPaste">
    <PhotoStrip ref="oStrip" :photos="aPhotos" @files="addPhotos" @remove="removePhoto" />

    <div class="pump">
      <label v-for="oField in aPumpFields" :key="oField.name" :class="`pump-${oField.name}`">
        <span>{{ oField.label }}<template v-if="oWorkedOut === oField.name">, calculado</template></span>
        <span class="pump-line">
          <input v-model="oForm[oField.name]" class="wide" :data-field="oField.name" inputmode="decimal" :placeholder="formatNumber(0, oField.decimals)" enterkeyhint="next" @input="onPumpInput(oField.name)" @focus="sFocused = oField.name" @blur="onPumpBlur(oField.name)" />
          <i>{{ oField.unit }}</i>
        </span>
      </label>
      <p v-if="oCheck" class="pump-check" :class="{ 'is-wrong': !oCheck.matches }">
        <AppIcon :name="oCheck.matches ? 'check' : 'alert'" :size="18" />{{ oCheck.text }}
        <button v-if="!oCheck.matches" type="button" @click="fixTotal">Corregir total</button>
      </p>
    </div>

    <div v-if="aNumbers.length && sFocused" class="numbers" role="group" aria-label="Números de la foto">
      <button v-for="(oNumber, iIndex) in aNumbers" :key="iIndex" type="button" class="press" @pointerdown.prevent @click="usePhotoNumber(oNumber)">{{ oNumber.text }}</button>
    </div>

    <div class="pair">
      <label class="field">
        <span>Kilómetros del coche</span>
        <input v-model="oForm.odometer" class="input" data-field="odometer" inputmode="numeric" aria-describedby="odometer-hint" :placeholder="oPreviousReading ? formatNumber(oPreviousReading.odometer as number) : ''" @focus="sFocused = 'odometer'" />
      </label>
      <label class="field"><span>Fecha</span><input v-model="oForm.date" class="input" type="date" :max="sToday" /></label>
      <small id="odometer-hint" class="hint pair-hint" :class="{ 'hint--warn': oOdometerHint.warn }">{{ oOdometerHint.text }}</small>
    </div>

    <StationField v-model="oForm.station" :used="aStations" :photo-place="oPhotoPlace" :hint="sStationHint" @typed="onStationTyped" />

    <label class="switch">
      <input v-model="oForm.full" type="checkbox" role="switch" />
      <span class="switch-track"><i></i></span>
      <span><b>Depósito lleno</b><small class="hint">Hasta que saltó el surtidor. Hace falta para medir el consumo.</small></span>
    </label>

    <button v-if="!bShowMore" type="button" class="button button--plain more" @click="bShowMore = true">Más datos<AppIcon name="chevron" :size="20" /></button>
    <template v-else>
      <label class="field"><span>Consumo que marca el coche, en L/100 km</span><input v-model="oForm.tripConsumption" class="input" data-field="tripConsumption" inputmode="decimal" placeholder="4,9" /></label>
      <label class="field"><span>Notas</span><textarea v-model="oForm.notes" class="input" rows="2"></textarea></label>
    </template>

    <p v-if="oTwin" class="hint hint--warn" role="status">Ya tienes uno igual el {{ formatDay(oTwin.date) }}: {{ formatNumber(oTwin.total, 2) }} € y {{ formatNumber(oTwin.liters, 2) }} L.</p>
    <p v-if="sError" class="hint hint--warn" role="alert">{{ sError }}</p>
    <div class="actions">
      <HoldButton v-if="oInitial" @confirm="oEmit('remove', oInitial.id)" />
      <button type="submit" class="button button--fuel">{{ oInitial ? 'Guardar cambios' : 'Guardar repostaje' }}</button>
    </div>
  </form>
</template>

<style scoped>
.form { display: grid; gap: 20px; grid-template-columns: minmax(0, 1fr); }
/* The panel of a pump: dark glass and wide figures */
.pump { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 20px; padding: 16px 18px 14px; border-radius: 18px; background: var(--field); color: var(--field-ink); }
.pump label { display: grid; min-width: 0; }
.pump label > span:first-child { font-size: 0.875rem; font-weight: 520; color: var(--field-soft); }
.pump-total { grid-column: 1 / -1; }
.pump-line { display: flex; align-items: baseline; gap: 8px; border-bottom: 2px solid color-mix(in srgb, var(--field-ink) 26%, transparent); transition: border-color 160ms; }
.pump-line:focus-within { border-color: var(--fuel); }
.pump-line i { font-style: normal; font-weight: 560; color: var(--field-soft); }
.pump input { flex: 1; min-width: 0; width: 100%; padding: 2px 0 4px; border: 0; border-radius: 6px 6px 0 0; background: none; font-size: 1.75rem; line-height: 1.2; caret-color: var(--fuel); }
.pump input:focus { outline: none; }
.pump input::placeholder { color: color-mix(in srgb, var(--field-ink) 24%, transparent); }
.pump-total input { font-size: 2.75rem; }
.pump-check { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 0.9375rem; }
.pump-check svg { color: var(--fuel); }
.pump-check button { font-weight: 640; text-decoration: underline; text-underline-offset: 3px; min-height: 32px; }
.numbers { display: flex; gap: 8px; margin: -8px calc(var(--edge) * -1); padding: 2px var(--edge); overflow-x: auto; scrollbar-width: none; }
.numbers button { flex: none; min-height: 40px; padding: 0 14px; border-radius: 10px; font-weight: 600; background: color-mix(in srgb, var(--fuel) 28%, var(--paper)); }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.pair .input { min-width: 0; }
.pair-hint { grid-column: 1 / -1; margin-top: -5px; }
.switch { display: grid; grid-template-columns: auto 1fr; gap: 14px; align-items: center; cursor: pointer; }
.switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.switch b { display: block; font-weight: 580; }
.switch small { display: block; }
.switch-track { width: 54px; height: 32px; padding: 3px; border-radius: 16px; background: color-mix(in srgb, var(--ink) 24%, transparent); transition: background-color 220ms; }
.switch-track i { display: block; width: 26px; height: 26px; border-radius: 13px; background: #fff; transition: transform var(--time-snappy) var(--ease-snappy), width 160ms; }
.switch input:checked + .switch-track { background: var(--cheap); }
.switch input:checked + .switch-track i { transform: translateX(22px); }
.switch:active .switch-track i { width: 31px; }
.switch:active input:checked + .switch-track i { transform: translateX(17px); }
.switch input:focus-visible + .switch-track { outline: 3px solid var(--focus); outline-offset: 3px; }
.more { justify-self: start; margin: -6px 0 -6px -10px; }
.actions {
  position: sticky; bottom: calc(-20px - env(safe-area-inset-bottom)); z-index: 2; display: flex; gap: 10px;
  margin: 0 calc(var(--edge) * -1) calc(-20px - env(safe-area-inset-bottom)); padding: 12px var(--edge) calc(20px + env(safe-area-inset-bottom));
  background: linear-gradient(transparent, var(--paper) 12px);
}
.actions .button--fuel { flex: 1; min-height: 54px; }
.actions .hold { min-height: 54px; }
</style>

<style>
.flying-number {
  position: fixed; left: 0; top: 0; z-index: 10; padding: 2px 10px; border-radius: 9px; pointer-events: none;
  font-size: 1.375rem; font-stretch: 125%; font-weight: 640; background: var(--fuel); color: var(--fuel-ink); transform-origin: center;
}
</style>
