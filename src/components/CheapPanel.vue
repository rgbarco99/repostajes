<script setup lang="ts">
/* Where it pays to fill up now. The cheapest is not always the answer: the way there and
   back also burns fuel, and that comes off what it saves. */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import FinderDialog from './FinderDialog.vue'
import PriceChart from './PriceChart.vue'
import RollNumber from './RollNumber.vue'
import RouteSheet from './RouteSheet.vue'
import SegmentedControl from './SegmentedControl.vue'
import StationList from './StationList.vue'
import WordSelect from './WordSelect.vue'
import type { StationRow } from './StationField.vue'
import { formatNumber } from '../domain/format'
import { clockAt, openState, type OpenState } from '../domain/hours'
import { compareOffers, indexSpots, listTowns, mFuels, nameRows, provincesAround, sayWhen, searchTowns, type Fuel, type Offer, type Town } from '../domain/prices'
import { routeTo } from '../domain/routes'
import { formatDistance, MADRID } from '../domain/stations'
import { averageConsumption, chronological, tankLegs } from '../domain/stats'
import type { Refuel, Settings } from '../domain/types'
import { bServiceDown, iAsking, loadPrices, mSheets, sheetKey } from '../lib/prices'
import { aStations, bLocating, bLocationDenied, loadStations, locate, locateIfAllowed, oHere, sStationsState } from '../lib/stations'

const oProps = defineProps<{ refuels: Refuel[]; settings: Settings }>()
const oEmit = defineEmits<{ refuel: [sStation: string, oFrom: HTMLElement] }>()

/* --- What is asked for, written as a sentence ---------------------------------------------- */

const KEY = 'repostajes:baratas'
const readKept = (): { fuel?: Fuel; radius?: number } => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch {
    return {}
  }
}
const aRadii = [3, 5, 10, 15, 25, 40]
const oKept = readKept()
const sFuel = ref<Fuel>(oKept.fuel && oKept.fuel in mFuels ? oKept.fuel : '95')
const iRadius = ref(aRadii.includes(oKept.radius as number) ? (oKept.radius as number) : 10)
watch([sFuel, iRadius], () => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ fuel: sFuel.value, radius: iRadius.value }))
  } catch {
    /* private mode: it starts at 95 and 10 km again */
  }
})

const middle = (aValues: number[]): number => [...aValues].sort((fLeft, fRight) => fLeft - fRight)[Math.floor(aValues.length / 2)]
const iUsualLiters = (() => {
  const aLast = chronological(oProps.refuels).slice(-6).map((oItem) => oItem.liters)
  return aLast.length ? Math.max(5, Math.round(middle(aLast))) : Math.round(oProps.settings.tankLiters * 0.6)
})()
const iLiters = ref(iUsualLiters)
const aLiters = computed(() => {
  const iTank = Math.round(oProps.settings.tankLiters)
  const aSteps = Array.from({ length: Math.floor(iTank / 5) }, (_, iIndex) => (iIndex + 1) * 5)
  return [...new Set([...aSteps, iUsualLiters, iTank])].sort((iLeft, iRight) => iLeft - iRight)
})
const aLiterOptions = computed(() => aLiters.value.map((iOption) => ({ value: iOption, label: `${iOption} L`, note: iOption === iUsualLiters ? 'lo que sueles' : undefined })))
const aFuelOptions = (Object.keys(mFuels) as Fuel[]).map((sKey) => ({ value: sKey, label: mFuels[sKey].label }))
const aRadiusOptions = aRadii.map((iOption) => ({ value: iOption, label: `${iOption} km` }))
const fConsumption = computed(() => averageConsumption(tankLegs(oProps.refuels, oProps.settings.tankLiters).slice(-6)) ?? 5)

/* --- From where ------------------------------------------------------------------------------ */

const oTown = shallowRef<Town | null>(null)
const oFrom = computed(() => oTown.value ?? oHere.value ?? MADRID)
const sPlace = computed(() => (oTown.value ? oTown.value.name.split(', ')[0] : oHere.value ? 'donde estoy' : 'el centro de Madrid'))
const oFinder = ref<InstanceType<typeof FinderDialog>>()
const sSearch = ref('')
const iActive = ref(-1)
watch(sSearch, () => (iActive.value = -1))
const aTowns = computed(() => listTowns(aStations.value))
const aTownRows = computed<StationRow[]>(() =>
  (sSearch.value.trim() ? searchTowns(aTowns.value, sSearch.value) : aTowns.value.slice(0, 12)).map((oItem) => {
    const [sBrand, ...aRest] = oItem.name.split(', ')
    return { label: oItem.name, brand: sBrand, place: aRest.join(', '), distance: `${oItem.count} ${oItem.count === 1 ? 'gasolinera' : 'gasolineras'}`, used: false }
  }))
const chooseTown = (sName: string): void => {
  oTown.value = aTowns.value.find((oItem) => oItem.name === sName) ?? null
  void oFinder.value?.close()
}
const goHere = async (): Promise<void> => {
  void oFinder.value?.close()
  if (await locate()) oTown.value = null
}
const onFinderKey = (oEvent: KeyboardEvent): void => {
  if (oEvent.key === 'Enter') {
    oEvent.preventDefault()
    const oRow = aTownRows.value[Math.max(0, iActive.value)]
    if (oRow && (sSearch.value || iActive.value >= 0)) chooseTown(oRow.label)
    return
  }
  const iStep = { ArrowDown: 1, ArrowUp: -1 }[oEvent.key]
  if (!iStep) return
  oEvent.preventDefault()
  iActive.value = Math.min(aTownRows.value.length - 1, Math.max(-1, iActive.value + iStep))
}

/* --- Prices ------------------------------------------------------------------------------------ */

const aProvinces = computed(() => provincesAround(aStations.value, oFrom.value, iRadius.value))
const ask = (): void => {
  for (const sProvince of aProvinces.value) void loadPrices(sProvince, sFuel.value)
}
watch([() => aProvinces.value.join(), sFuel], ask, { immediate: true })
onMounted(() => {
  void loadStations()
  if (!oHere.value) void locateIfAllowed()
})

const mSpots = computed(() => indexSpots(aStations.value))
const aSheets = computed(() => aProvinces.value.flatMap((sProvince) => mSheets.get(sheetKey(sProvince, sFuel.value)) ?? []))
const oResult = computed(() => compareOffers(nameRows(aSheets.value.flatMap((oSheet) => oSheet.rows), mSpots.value), oFrom.value, { radius: iRadius.value, liters: iLiters.value, consumption: fConsumption.value }))
const bWaiting = computed(() => !aSheets.value.length && (iAsking.value > 0 || sStationsState.value === 'loading' || sStationsState.value === 'idle'))
/** Of the oldest one, when there is more than one province. */
const sAt = computed(() => aSheets.value.map((oSheet) => oSheet.at).sort()[0] ?? '')
const sWhen = computed(() => (sAt.value ? sayWhen(sAt.value) : ''))
const bOld = computed(() => bServiceDown.value && !iAsking.value && !!sAt.value && Date.now() - new Date(sAt.value).getTime() > 6 * 3_600_000)

const oUsed = computed(() => new Set(oProps.refuels.map((oItem) => oItem.station)))
const stateOf = (oOffer: Offer): OpenState | null => {
  const oClock = clockAt(oOffer.province)
  return openState(oOffer.hours, oClock.day, oClock.minute)
}
/** The one that saves most among the ones that are open. */
const oBest = computed(() => oResult.value.offers.find((oOffer) => stateOf(oOffer)?.open !== false) ?? oResult.value.offers[0] ?? null)
/** Fuel is not the only thing a trip costs: if one that is much nearer saves nearly the same, it is worth knowing. */
const oNearer = computed(() => {
  const oFirst = oBest.value
  if (!oFirst || oFirst.saving < 0.05 || oFirst.km < 3) return null
  return oResult.value.offers.find((oOffer) => oOffer.km < oFirst.km / 2 && oOffer.saving >= 0.5 && oOffer.saving > oFirst.saving - 1.5 && stateOf(oOffer)?.open !== false) ?? null
})
const sBestState = computed(() => (oBest.value ? stateOf(oBest.value)?.text : ''))

/* --- List ---------------------------------------------------------------------------------------- */

type Order = 'saving' | 'price' | 'km'
const sOrder = ref<Order>('saving')
const aOrders: { value: Order; label: string }[] = [{ value: 'saving', label: 'Ahorro' }, { value: 'price', label: 'Precio' }, { value: 'km', label: 'Cercanía' }]
const STEP = 10
const iShown = ref(STEP)
const sOpen = ref<string | null>(null)
watch([sOrder, oFrom, iRadius, sFuel], () => {
  iShown.value = STEP
  sOpen.value = null
})
const aSorted = computed(() => (sOrder.value === 'saving' ? oResult.value.offers : [...oResult.value.offers].sort((oLeft, oRight) => (sOrder.value === 'price' ? oLeft.price - oRight.price || oLeft.km - oRight.km : oLeft.km - oRight.km))))
const aListed = computed(() => aSorted.value.slice(0, iShown.value).map((oOffer) => ({ ...oOffer, state: stateOf(oOffer), used: oUsed.value.has(oOffer.label) })))
const saySaving = (fSaving: number): string => (Math.abs(fSaving) < 0.05 ? 'Como la media' : fSaving > 0 ? `Ahorras ${formatNumber(fSaving, 2)} €` : `${formatNumber(-fSaving, 2)} € más`)

/* On a phone there is no room for it: the points end up squashed together */
const oWide = matchMedia('(min-width: 720px) and (min-height: 500px)')
const bChart = ref(oWide.matches)
const onWide = (): void => void (bChart.value = oWide.matches)
onMounted(() => oWide.addEventListener('change', onWide))
onBeforeUnmount(() => oWide.removeEventListener('change', onWide))
const sPointed = ref<string | null>(null)
const oPointed = computed(() => oResult.value.offers.find((oOffer) => oOffer.label === sPointed.value) ?? null)

/* With a mouse, straight to Google Maps in another tab. Where people touch the screen, the
   phone asks which maps. Only then does the position of the station leave the app. */
const bTouch = matchMedia('(pointer: coarse)').matches
const oRoute = ref<InstanceType<typeof RouteSheet>>()
const onRoute = (oOffer: Offer, oEvent: Event): void => {
  if (!bTouch) return
  oEvent.preventDefault()
  void oRoute.value?.open({ latitude: oOffer.latitude, longitude: oOffer.longitude, name: oOffer.brand, place: oOffer.place })
}
const refuelAt = (oOffer: Offer, oEvent: Event): void => oEmit('refuel', oOffer.label, oEvent.currentTarget as HTMLElement)
</script>

<template>
  <div class="cheap-room"><div class="cheap">
    <p class="ask">
      Voy a echar
      <WordSelect v-model="iLiters" :options="aLiterOptions" label="Litros" />
      de
      <WordSelect v-model="sFuel" :options="aFuelOptions" label="Carburante" />
      a menos de
      <WordSelect v-model="iRadius" :options="aRadiusOptions" label="Distancia" />
      de
      <button type="button" class="pick" aria-haspopup="dialog" :aria-label="`Sitio: ${sPlace}`" @click="oFinder?.open($event.currentTarget as HTMLElement)"><b>{{ sPlace }}</b></button>
    </p>
    <button v-if="!oHere && !oTown && !bLocationDenied" type="button" class="here" @click="goHere"><AppIcon name="pin" :size="20" />{{ bLocating ? 'Buscándote…' : 'Usar mi ubicación' }}</button>
    <p v-else-if="bLocationDenied && !oTown" class="hint">Sin permiso de ubicación. Toca el sitio para elegir otro.</p>

    <div v-if="bWaiting" class="totem totem--wait" role="status"><p>Preguntando los precios al Ministerio…</p></div>
    <div v-else-if="!aSheets.length" class="none">
      <p class="none-title">Ahora mismo no hay precios</p>
      <p class="hint">{{ sStationsState === 'failed' ? 'No hay conexión y todavía no hay nada guardado en este dispositivo.' : 'No se puede preguntar al Ministerio y todavía no hay ninguna copia guardada. Suele volver en unas horas.' }}</p>
      <button type="button" class="button button--line" @click="loadStations().then(ask)">Volver a probar</button>
    </div>
    <div v-else-if="!oBest" class="none">
      <p class="none-title">No hay gasolineras a menos de {{ iRadius }} km</p>
      <p class="hint">Prueba con más distancia u otro sitio.</p>
    </div>

    <template v-else>
      <!-- The sign at the entrance of a petrol station -->
      <section class="totem" aria-label="La que más compensa">
        <div class="totem-name">
          <h3>{{ oBest.brand }}</h3>
          <p>{{ oBest.place }}</p>
          <p>A {{ formatDistance(oBest.km) }}<template v-if="sBestState">. {{ sBestState }}</template></p>
        </div>
        <p class="totem-price wide"><RollNumber :value="formatNumber(oBest.price, 3)" /><small>€/L</small></p>
        <p class="totem-why">
          <template v-if="oBest.saving >= 0.05">Ahorras <b>{{ formatNumber(oBest.saving, 2) }} €</b> frente al precio medio de la zona, con la ida y la vuelta ya descontadas.<template v-if="oNearer"> Mucho más cerca, a {{ formatDistance(oNearer.km) }}, tienes {{ oNearer.brand }} y ahorras {{ formatNumber(oNearer.saving, 2) }} €.</template></template>
          <template v-else>Por aquí hay poca diferencia de precio. Contando el viaje, esta es la que menos te cuesta.</template>
        </p>
        <div class="totem-actions">
          <a class="button button--fuel" :href="routeTo('google', oBest)" target="_blank" rel="noopener noreferrer" :aria-haspopup="bTouch ? 'dialog' : undefined" @click="onRoute(oBest, $event)">Cómo llegar</a>
          <button type="button" class="button totem-refuel" @click="refuelAt(oBest, $event)">Repostar aquí</button>
        </div>
      </section>

      <section v-if="bChart && oResult.offers.length > 2 && oResult.average">
        <header>
          <h3>Precio y distancia</h3>
          <p v-if="oPointed"><b>{{ formatNumber(oPointed.price, 3) }} €</b> en {{ oPointed.brand }}, a {{ formatDistance(oPointed.km) }}. {{ saySaving(oPointed.saving) }}{{ oPointed.saving <= -0.05 ? ' que la media' : '' }}.</p>
          <p v-else>Cada punto es una gasolinera. En la zona verde compensa ir; por encima, el viaje sale más caro.</p>
        </header>
        <PriceChart v-model:selected="sPointed" :offers="oResult.offers" :average="oResult.average" :radius="iRadius" :liters="iLiters" :consumption="fConsumption" :best="oBest.label" />
      </section>

      <section>
        <header class="list-head">
          <h3>{{ oResult.offers.length }} {{ oResult.offers.length === 1 ? 'gasolinera' : 'gasolineras' }}</h3>
          <SegmentedControl v-model="sOrder" :options="aOrders" label="Ordenar por" small />
        </header>
        <TransitionGroup tag="ol" name="swap" class="offers">
          <li v-for="oOffer in aListed" :key="oOffer.label" :class="{ 'is-open': sOpen === oOffer.label }">
            <button type="button" class="offer" :aria-expanded="sOpen === oOffer.label" @click="sOpen = sOpen === oOffer.label ? null : oOffer.label">
              <span class="offer-name"><b>{{ oOffer.brand }}</b><small v-if="oOffer.used"> ya has ido</small></span>
              <span class="offer-price wide">{{ formatNumber(oOffer.price, 3) }}</span>
              <span class="offer-place">{{ oOffer.place }}<br />A {{ formatDistance(oOffer.km) }}<template v-if="oOffer.state">. <span :class="{ 'is-shut': !oOffer.state.open }">{{ oOffer.state.text }}</span></template></span>
              <span class="offer-saving" :class="{ 'is-saving': oOffer.saving >= 0.05 }">{{ saySaving(oOffer.saving) }}</span>
            </button>
            <div class="offer-more" :inert="sOpen !== oOffer.label"><div>
              <p v-if="oOffer.hours" class="hint">Horario: {{ oOffer.hours }}</p>
              <a class="button button--line" :href="routeTo('google', oOffer)" target="_blank" rel="noopener noreferrer" :aria-haspopup="bTouch ? 'dialog' : undefined" @click="onRoute(oOffer, $event)">Cómo llegar</a>
              <button type="button" class="button button--line" @click="refuelAt(oOffer, $event)">Repostar aquí</button>
            </div></div>
          </li>
        </TransitionGroup>
        <button v-if="aSorted.length > iShown" type="button" class="button button--plain more" @click="iShown += 20">Ver {{ Math.min(20, aSorted.length - iShown) }} más<AppIcon name="chevron" /></button>
      </section>
    </template>

    <p v-if="aSheets.length" class="source">
      Precios de {{ sWhen }}, del Geoportal Gasolineras (MITECO), sin descuentos de apps ni tarjetas.
      <template v-if="bOld">Ahora no se puede preguntar al Ministerio y estos son los últimos que hay.</template>
      El viaje se calcula con {{ formatNumber(fConsumption, 1) }} L/100 km.
    </p>

    <RouteSheet v-if="bTouch" ref="oRoute" />
    <FinderDialog ref="oFinder" v-model:search="sSearch" label="Buscar un sitio" placeholder="Pueblo o ciudad" list-id="towns-list" :active-id="iActive >= 0 ? `towns-${iActive}` : undefined" @key="onFinderKey">
      <StationList
        id="towns" name="Sitios" :rows="aTownRows" :active="iActive" :caption="aTownRows.length ? 'Buscar alrededor de' : 'Ningún sitio con gasolinera se llama así.'" source="" :can-locate="!bLocationDenied" :locating="bLocating"
        @choose="chooseTown" @locate="goHere" @scrolled="oFinder?.hideKeyboard()"
      />
    </FinderDialog>
  </div></div>
</template>

<style scoped>
.cheap-room { container-type: inline-size; }
.cheap { background: var(--paper); border-radius: 18px; padding: var(--edge); display: grid; gap: 24px; grid-template-columns: minmax(0, 1fr); }
.ask { font-size: 1.3125rem; line-height: 1.75; font-weight: 480; }
.pick { position: relative; display: inline-block; font-size: inherit; line-height: 1.35; border-bottom: 2px solid var(--fuel); transition: border-color 160ms; }
.pick b { font-weight: 700; }
.here { justify-self: start; display: inline-flex; align-items: center; gap: 8px; min-height: 44px; margin: -14px 0 -8px; font-weight: 640; color: var(--focus); }

.totem { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 18px; border-radius: 18px; background: var(--field); color: var(--field-ink); }
.totem h3 { font-size: 1.375rem; line-height: 1.25; }
.totem-name p { font-size: 0.9375rem; color: var(--field-soft); }
.totem-price { font-size: clamp(3.25rem, 19cqi, 5rem); line-height: 1; color: var(--fuel); white-space: nowrap; }
.totem-price small { margin-left: 10px; font-size: 1.125rem; font-weight: 560; font-stretch: 100%; letter-spacing: 0; color: var(--field-soft); }
.totem-why { text-wrap: pretty; }
.totem-why b { font-weight: 700; }
.totem-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 2px; }
.totem-actions .button { text-decoration: none; padding-inline: 10px; }
.totem-refuel { background: color-mix(in srgb, var(--field-ink) 13%, var(--field)); }
.totem--wait { min-height: 190px; place-items: center; color: var(--field-soft); }
.totem--wait p { animation: wait 1.5s ease-in-out infinite alternate; }
@keyframes wait { from { opacity: 0.45; } }
.none { display: grid; gap: 8px; justify-items: start; padding: 4px 0 8px; }
.none-title { font-size: 1.25rem; font-weight: 660; line-height: 1.3; }
.none .button { margin-top: 8px; }

section { display: grid; gap: 10px; min-width: 0; }
h3 { font-size: 1.125rem; font-weight: 680; }
section header p { min-height: 2.7rem; color: var(--ink-soft); font-size: 0.9375rem; text-wrap: pretty; }
section header b { color: var(--ink); font-weight: 680; }
.list-head { display: grid; gap: 10px; }
.offers { list-style: none; margin: 0; padding: 0; }
.offers li { background: var(--paper); border-top: 1px solid var(--line); }
.offers li:first-child { border-top: 0; }
.offer { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 12px; padding: 12px 0; text-align: left; align-items: baseline; }
.offer-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.offer-name b { font-weight: 640; }
.offer-name small { color: var(--cheap); }
.offer-price { font-size: 1.25rem; text-align: right; }
.offer-place { font-size: 0.875rem; line-height: 1.4; color: var(--ink-soft); }
.offer-place .is-shut { color: var(--dear); }
.offer-saving { align-self: end; font-size: 0.875rem; font-weight: 560; text-align: right; color: var(--ink-soft); white-space: nowrap; }
.offer-saving.is-saving { color: var(--cheap); font-weight: 640; }
.offer-more { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 320ms var(--ease-soft); }
.offer-more > div { min-height: 0; overflow: hidden; display: grid; grid-template-columns: 1fr 1fr; gap: 0 10px; }
.offer-more p { grid-column: 1 / -1; padding-bottom: 10px; }
.offer-more .button { text-decoration: none; margin: 1px 1px 16px; }
.is-open .offer-more { grid-template-rows: 1fr; }
.swap-move { transition: transform 420ms var(--ease-soft); }
.swap-enter-active { transition: opacity 220ms; }
.swap-enter-from { opacity: 0; }
.more { justify-self: center; }
.source { padding-top: 14px; border-top: 1px solid var(--line); font-size: 0.8125rem; line-height: 1.45; color: var(--ink-soft); text-wrap: pretty; }
@media (hover: hover) and (pointer: fine) { .totem-refuel:hover { background: color-mix(in srgb, var(--field-ink) 20%, var(--field)); } .offer:hover b { text-decoration: underline; text-underline-offset: 3px; } }
@media (min-width: 720px) { .cheap { padding: 28px; } }
@container (min-width: 620px) {
  .totem { grid-template-columns: minmax(0, 1fr) auto; column-gap: 24px; padding: 24px 26px; }
  .totem-price { align-self: center; font-size: 4.25rem; }
  .totem-why { align-self: center; }
  .totem-actions { grid-template-columns: auto auto; justify-content: end; align-items: center; }
  .totem-actions .button { padding-inline: 20px; }
  .list-head { grid-template-columns: 1fr 340px; align-items: center; }
}
</style>
