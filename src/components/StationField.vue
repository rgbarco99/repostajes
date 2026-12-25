<script lang="ts">
export interface StationRow {
  label: string
  brand: string
  place: string
  distance: string
  used: boolean
}
</script>

<script setup lang="ts">
/* Text field with every public petrol station in Spain behind it. The text always wins:
   anything can be written, the list only helps.

   With a mouse the list drops under the field. On a phone the field is a button that opens
   the search on the whole screen. */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import FinderDialog from './FinderDialog.vue'
import StationList from './StationList.vue'
import { formatDay } from '../domain/format'
import { formatDistance, MADRID, plainText, searchStations, splitStation, type Point } from '../domain/stations'
import { loop, reducedMotion, Spring, springs } from '../motion/spring'
import { aStations, bLocating, bLocationDenied, loadStations, locate, locateIfAllowed, oHere, sStationsDate, sStationsState } from '../lib/stations'

const oProps = defineProps<{ used: string[]; photoPlace: Point | null; hint: string }>()
const oEmit = defineEmits<{ typed: [] }>()
const sText = defineModel<string>({ required: true })

const sId = useId()
const oRoot = ref<HTMLElement>()
const oInput = ref<HTMLInputElement>()
const bOpen = ref(false)
const bTyped = ref(false) // until something is typed the list shows everything, not matches of the current name
const sSearch = ref('') // what is typed in the search of the phone
const iActive = ref(-1)

const oPhone = matchMedia('(pointer: coarse), (max-width: 719px)')
const bPhone = ref(oPhone.matches)
const onPhoneChange = (): void => {
  bPhone.value = oPhone.matches
  bOpen.value = false
}

const oFrom = computed(() => oProps.photoPlace ?? oHere.value)
const sQuery = computed(() => (bPhone.value ? sSearch.value : bTyped.value ? sText.value : '').trim())

const aRows = computed<StationRow[]>(() => {
  const aFound = searchStations(aStations.value, sQuery.value, oFrom.value ?? MADRID, 25)
  const oUsed = new Set(oProps.used)
  const aFoundRows = aFound.map(({ station: oStation, km }) => ({
    label: oStation.label, brand: oStation.brand, place: [oStation.address, oStation.town].filter(Boolean).join(', '), distance: oFrom.value ? formatDistance(km) : '', used: oUsed.has(oStation.label),
  }))
  // Usual places also show when they match: first of all or, if we know where you are, after the three nearest
  const aWords = sQuery.value.toLowerCase().split(/\s+/)
  const aUsual = oProps.used
    .filter((sLabel) => !sQuery.value || aWords.every((sWord) => sLabel.toLowerCase().includes(sWord)))
    .slice(0, 3)
    .map((sLabel) => aFoundRows.find((oRow) => oRow.label === sLabel) ?? { label: sLabel, ...splitStation(sLabel), distance: '', used: true })
  const iLead = oFrom.value ? 3 : 0
  const aLead = aFoundRows.slice(0, iLead)
  const oShown = new Set<string>()
  return [...aLead, ...aUsual, ...aFoundRows.slice(iLead)].filter((oRow) => !oShown.has(oRow.label) && oShown.add(oRow.label))
})
const oChosen = computed(() => splitStation(sText.value))
const sCaption = computed(() => {
  if (sStationsState.value === 'loading') return 'Cargando la lista…'
  if (sStationsState.value === 'failed') return 'Sin conexión para bajar la lista. Puedes escribir el nombre a mano.'
  if (!aRows.value.length) return bPhone.value ? 'Ninguna coincide.' : 'Ninguna coincide. Se guardará lo que has escrito.'
  if (oProps.photoPlace) return 'Ordenadas desde el sitio de la foto'
  return oHere.value ? 'Ordenadas desde donde estás' : 'Ordenadas desde el centro de Madrid'
})
const oListProps = computed(() => ({
  id: sId,
  rows: aRows.value,
  active: iActive.value,
  caption: sCaption.value,
  source: `Geoportal Gasolineras, MITECO${sStationsDate.value ? `. Lista del ${formatDay(sStationsDate.value)}` : ''}`,
  canLocate: !oFrom.value && !bLocationDenied.value,
  locating: bLocating.value,
}))

const bLoose = computed(() => {
  const sBest = plainText(aRows.value[0]?.label ?? '')
  return !plainText(sQuery.value).split(' ').every((sWord) => sBest.includes(sWord))
})

const start = (): void => {
  bOpen.value = true
  bTyped.value = false
  sSearch.value = ''
  iActive.value = -1
  void loadStations()
  if (!oFrom.value) void locateIfAllowed()
}
const choose = (sLabel: string): void => {
  sText.value = sLabel
  oEmit('typed')
  if (bPhone.value) return closeSearch()
  closeList()
  oInput.value?.blur()
}

/* --- Computer: the list under the field ------------------------------------------------- */

const openList = async (): Promise<void> => {
  if (bOpen.value) return
  start()
  await nextTick()
  oInput.value?.select()
  // The whole list in sight, not half of it under the save button
  const oScroller = oRoot.value?.closest('.sheet-content')
  if (!oScroller) return
  const fFrom = oScroller.scrollTop
  const fAbove = (oRoot.value as HTMLElement).getBoundingClientRect().top - oScroller.getBoundingClientRect().top - 4
  if (reducedMotion()) return void (oScroller.scrollTop = fFrom + fAbove)
  // By hand: the smooth scroll of the browser stops as soon as something is typed
  const oSpring = new Spring(0, springs.sheet)
  oSpring.target = 1
  loop((fSeconds) => {
    oSpring.step(fSeconds)
    const bDone = oSpring.isSettled(0.002)
    oScroller.scrollTop = fFrom + fAbove * (bDone ? 1 : oSpring.value)
    return !bDone && bOpen.value
  })
}
const closeList = (): void => {
  bOpen.value = false
  bTyped.value = false
}
const onInput = (): void => {
  bTyped.value = true
  bOpen.value = true
  iActive.value = -1
  oEmit('typed')
}
const onBlur = (oEvent: FocusEvent): void => {
  if (!bPhone.value && !oRoot.value?.contains(oEvent.relatedTarget as Node | null)) closeList()
}
const clear = (): void => {
  sText.value = ''
  oEmit('typed')
  if (bPhone.value) return
  onInput()
  oInput.value?.focus()
}

/* --- Phone: the search on the whole screen ----------------------------------------------- */

const oFinder = ref<InstanceType<typeof FinderDialog>>()
const oButton = ref<HTMLButtonElement>()
const openSearch = (): void => {
  start()
  oFinder.value?.open(oButton.value as HTMLElement)
}
const closeSearch = (): void => void oFinder.value?.close()

watch(sSearch, () => (iActive.value = -1))

/* --- Keys --------------------------------------------------------------------------------- */

const onKey = (oEvent: KeyboardEvent): void => {
  if (oEvent.key === 'Escape' && bOpen.value) {
    // Closes the list, not the whole form
    oEvent.preventDefault()
    oEvent.stopPropagation()
    return closeList()
  }
  if (oEvent.key === 'Enter') {
    if (!bOpen.value) return
    oEvent.preventDefault()
    if (iActive.value >= 0) return choose(aRows.value[iActive.value].label)
    if (!bPhone.value) return closeList()
    if (sQuery.value && aRows.value.length <= 1) return choose(aRows.value[0]?.label ?? sQuery.value)
    return oFinder.value?.hideKeyboard() // and the list stays
  }
  const iStep = { ArrowDown: 1, ArrowUp: -1 }[oEvent.key]
  if (!iStep) return
  oEvent.preventDefault()
  if (!bOpen.value) return void openList()
  iActive.value = Math.min(aRows.value.length - 1, Math.max(-1, iActive.value + iStep))
}

onMounted(() => {
  void loadStations()
  oPhone.addEventListener('change', onPhoneChange)
})
onBeforeUnmount(() => oPhone.removeEventListener('change', onPhoneChange))
</script>

<template>
  <div ref="oRoot" class="station" @focusout="onBlur">
    <label :id="`${sId}-label`" class="field-label" :for="sId">Gasolinera</label>
    <div class="station-box">
      <button v-if="bPhone" :id="sId" ref="oButton" type="button" class="input station-button" data-field="station" aria-haspopup="dialog" :aria-labelledby="`${sId}-label ${sId}`" @click="openSearch">
        <template v-if="sText"><b>{{ oChosen.brand }}</b><small v-if="oChosen.place">{{ oChosen.place }}</small></template>
        <span v-else>Marca, calle o pueblo</span>
      </button>
      <input
        v-else :id="sId" ref="oInput" v-model="sText" class="input" data-field="station" role="combobox" aria-autocomplete="list" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done"
        placeholder="Marca, calle o pueblo" :aria-expanded="bOpen" :aria-controls="`${sId}-list`" :aria-activedescendant="iActive >= 0 ? `${sId}-${iActive}` : undefined"
        @focus="openList" @click="openList" @input="onInput" @keydown="onKey"
      />
      <button v-if="sText" type="button" class="station-clear" aria-label="Vaciar gasolinera" @pointerdown.prevent @click="clear"><AppIcon name="close" :size="18" /></button>
    </div>
    <p v-if="hint && (bPhone || !bOpen)" class="hint" role="status">{{ hint }}</p>

    <StationList v-if="bOpen && !bPhone" class="station-drop" v-bind="oListProps" @choose="choose" @locate="locate()" />

    <FinderDialog
      v-if="bPhone" ref="oFinder" v-model:search="sSearch" label="Buscar gasolinera" placeholder="Marca, calle o pueblo" :list-id="`${sId}-list`" :active-id="iActive >= 0 ? `${sId}-${iActive}` : undefined"
      @key="onKey" @closed="bOpen = false"
    >
      <StationList v-bind="oListProps" :free-text="sQuery" :free-first="bLoose" @choose="choose" @locate="locate()" @scrolled="oFinder?.hideKeyboard()" />
    </FinderDialog>
  </div>
</template>

<style scoped>
.station { display: grid; gap: 6px; }
.station-box { position: relative; }
.station-box .input { padding-right: 48px; text-overflow: ellipsis; }
.station-clear { position: absolute; right: 2px; top: 50%; translate: 0 -50%; width: 44px; height: 44px; display: grid; place-items: center; color: var(--ink-soft); }
.station-button { display: grid; align-content: center; justify-items: start; text-align: left; min-height: 50px; height: auto; padding-block: 7px; }
.station-button > * { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.station-button b { font-weight: 560; }
.station-button small { font-size: 0.875rem; line-height: 1.35; color: var(--ink-soft); }
.station-button span { color: color-mix(in srgb, var(--ink-soft) 60%, transparent); }
.station-drop { height: 378px; border: 1.5px solid var(--line); border-radius: 14px; overflow: hidden; animation: unfold var(--time-soft) var(--ease-soft); }
@keyframes unfold { from { clip-path: inset(0 0 100% 0 round 14px); } to { clip-path: inset(0 0 0 0 round 14px); } }

</style>
