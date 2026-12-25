<script setup lang="ts">
/* Text field with every public petrol station in Spain behind it. The text always wins:
   anything can be written, the list only helps. */
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { formatDay } from '../domain/format'
import { formatDistance, MADRID, searchStations, splitStation, type Point } from '../domain/stations'
import { reducedMotion } from '../motion/spring'
import { aStations, bLocating, bLocationDenied, loadStations, locate, locateIfAllowed, oHere, sStationsDate, sStationsState } from '../lib/stations'

const oProps = defineProps<{ used: string[]; photoPlace: Point | null; hint: string }>()
const oEmit = defineEmits<{ typed: [] }>()
const sText = defineModel<string>({ required: true })

const sId = useId()
const oRoot = ref<HTMLElement>()
const oInput = ref<HTMLInputElement>()
const oListComponent = ref<{ $el: HTMLElement }>()
const oList = computed(() => oListComponent.value?.$el)
const bOpen = ref(false)
const bTyped = ref(false) // until something is typed the list shows everything, not matches of the current name
const iActive = ref(-1)

const oFrom = computed(() => oProps.photoPlace ?? oHere.value)
const sQuery = computed(() => (bTyped.value ? sText.value.trim() : ''))

interface Row {
  label: string
  brand: string
  place: string
  distance: string
  used: boolean
}
const aRows = computed<Row[]>(() => {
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
const sCaption = computed(() => {
  if (sStationsState.value === 'loading') return 'Cargando la lista…'
  if (sStationsState.value === 'failed') return 'Sin conexión para bajar la lista. Puedes escribir el nombre a mano.'
  if (!aRows.value.length) return 'Ninguna coincide. Se guardará lo que has escrito.'
  if (oProps.photoPlace) return 'Ordenadas desde el sitio de la foto'
  return oHere.value ? 'Ordenadas desde donde estás' : 'Ordenadas desde el centro de Madrid'
})

const open = async (): Promise<void> => {
  if (bOpen.value) return
  bOpen.value = true
  bTyped.value = false
  iActive.value = -1
  void loadStations()
  if (!oFrom.value) void locateIfAllowed()
  await nextTick()
  oInput.value?.select()
  // The keyboard takes half of the phone: the field goes to the top and the list below it
  const oScroller = oRoot.value?.closest('.sheet-content')
  if (oScroller && matchMedia('(pointer: coarse)').matches) {
    const fAbove = (oRoot.value as HTMLElement).getBoundingClientRect().top - oScroller.getBoundingClientRect().top
    oScroller.scrollBy({ top: fAbove - 4, behavior: reducedMotion() ? 'instant' : 'smooth' })
  }
}
const close = (): void => {
  bOpen.value = false
  bTyped.value = false
}
const onInput = (): void => {
  bTyped.value = true
  bOpen.value = true
  iActive.value = -1
  oEmit('typed')
}
watch(sQuery, () => oList.value?.scrollTo({ top: 0 }))

const choose = (oRow: Row): void => {
  sText.value = oRow.label
  oEmit('typed')
  close()
  oInput.value?.blur()
}
const clear = (): void => {
  sText.value = ''
  onInput()
  oInput.value?.focus()
}
const onKey = (oEvent: KeyboardEvent): void => {
  if (oEvent.key === 'Escape' && bOpen.value) {
    // Closes the list, not the whole form
    oEvent.preventDefault()
    oEvent.stopPropagation()
    return close()
  }
  if (oEvent.key === 'Enter') {
    if (!bOpen.value) return
    oEvent.preventDefault()
    if (iActive.value >= 0) choose(aRows.value[iActive.value])
    else close()
    return
  }
  const iStep = { ArrowDown: 1, ArrowUp: -1 }[oEvent.key]
  if (!iStep) return
  oEvent.preventDefault()
  if (!bOpen.value) return void open()
  iActive.value = Math.min(aRows.value.length - 1, Math.max(-1, iActive.value + iStep))
  void nextTick(() => oList.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }))
}
const onBlur = (oEvent: FocusEvent): void => {
  if (!oRoot.value?.contains(oEvent.relatedTarget as Node | null)) close()
}
onMounted(() => void loadStations())
</script>

<template>
  <div ref="oRoot" class="station" :class="{ 'is-open': bOpen }" @focusout="onBlur">
    <label class="field-label" :for="sId">Gasolinera</label>
    <div class="station-box">
      <input
        :id="sId" ref="oInput" v-model="sText" class="input" data-field="station" role="combobox" aria-autocomplete="list" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done"
        placeholder="Marca, calle o pueblo" :aria-expanded="bOpen" :aria-controls="`${sId}-list`" :aria-activedescendant="iActive >= 0 ? `${sId}-${iActive}` : undefined"
        @focus="open" @click="open" @input="onInput" @keydown="onKey"
      />
      <button v-if="sText" type="button" class="station-clear" aria-label="Vaciar gasolinera" @pointerdown.prevent @click="clear"><AppIcon name="close" :size="18" /></button>
    </div>
    <p v-if="!bOpen && hint" class="hint" role="status">{{ hint }}</p>

    <div v-if="bOpen" class="station-drop">
      <div class="station-top">
        <span class="hint" role="status">{{ sCaption }}</span>
        <button v-if="!oFrom && !bLocationDenied" type="button" @pointerdown.prevent @click="locate()"><AppIcon name="pin" :size="18" />{{ bLocating ? 'Buscándote…' : 'Cerca de mí' }}</button>
      </div>
      <TransitionGroup :id="`${sId}-list`" ref="oListComponent" tag="ul" name="glide" role="listbox" aria-label="Gasolineras" class="station-list">
        <li
          v-for="(oRow, iIndex) in aRows" :id="`${sId}-${iIndex}`" :key="oRow.label" role="option" :aria-selected="iIndex === iActive"
          @pointerdown.prevent @click="choose(oRow)"
        >
          <b>{{ oRow.brand }}<small v-if="oRow.used"> ya has ido</small></b><span class="station-distance">{{ oRow.distance }}</span>
          <span class="station-place">{{ oRow.place }}</span>
        </li>
      </TransitionGroup>
      <p class="station-source">Geoportal Gasolineras, MITECO{{ sStationsDate ? `. Lista del ${formatDay(sStationsDate)}` : '' }}</p>
    </div>
  </div>
</template>

<style scoped>
.station { display: grid; gap: 6px; }
.station-box { position: relative; }
.station-box .input { padding-right: 48px; text-overflow: ellipsis; }
.station-clear { position: absolute; right: 2px; top: 2px; width: 44px; height: 44px; display: grid; place-items: center; color: var(--ink-soft); }
.station-drop { border: 1.5px solid var(--line); border-radius: 14px; overflow: hidden; animation: unfold var(--time-soft) var(--ease-soft); }
@keyframes unfold { from { clip-path: inset(0 0 100% 0 round 14px); } to { clip-path: inset(0 0 0 0 round 14px); } }
.station-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 46px; padding: 4px 14px; border-bottom: 1px solid var(--line); }
.station-top button { flex: none; display: inline-flex; align-items: center; gap: 6px; min-height: 38px; font-size: 0.9375rem; font-weight: 640; color: var(--focus); }
.station-list { position: relative; list-style: none; margin: 0; padding: 0; height: 268px; overflow-y: auto; overscroll-behavior: contain; }
.station-list li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 12px; padding: 9px 14px; cursor: pointer; background: var(--paper); }
.station-list li + li { border-top: 1px solid var(--line); }
.station-list li[aria-selected='true'], .station-list li:active { background: var(--hover); }
.station-list b { font-weight: 620; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.station-list small { font-weight: 480; color: var(--cheap); }
.station-place { grid-column: 1 / -1; font-size: 0.875rem; line-height: 1.35; color: var(--ink-soft); }
.station-distance { font-size: 0.9375rem; font-weight: 560; }
.station-source { padding: 6px 14px 7px; border-top: 1px solid var(--line); font-size: 0.75rem; color: var(--ink-soft); }
/* While typing, the ones that stay slide to their new place */
.glide-move { transition: transform 260ms var(--ease-soft); }
.glide-enter-active { transition: opacity 160ms; }
.glide-enter-from { opacity: 0; }
/* Room to bring the field to the top, above the keyboard */
@media (pointer: coarse) { .station.is-open { padding-bottom: 230px; } }
@media (hover: hover) and (pointer: fine) { .station-list li:hover { background: var(--hover); } .station-list { height: 300px; } }
</style>
