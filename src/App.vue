<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRegisterSW } from 'virtual:pwa-register/vue'
import AppIcon from './components/AppIcon.vue'
import CheapPanel from './components/CheapPanel.vue'
import MorphSheet from './components/MorphSheet.vue'
import RefuelForm from './components/RefuelForm.vue'
import RefuelTable from './components/RefuelTable.vue'
import SegmentedControl from './components/SegmentedControl.vue'
import SettingsForm from './components/SettingsForm.vue'
import StatsPanel from './components/StatsPanel.vue'
import TankHero from './components/TankHero.vue'
import { formatDay, formatNumber, toDayString } from './domain/format'
import { chronological, estimateTank } from './domain/stats'
import type { Refuel } from './domain/types'
import { session } from './lib/session'
import { store } from './lib/store'
import { loadStations } from './lib/stations'
import { warmUpReader } from './ocr/client'
import AccessView from './views/AccessView.vue'

const { sState } = session
const { aRefuels, oSettings, bReady, sStatus, sError, iPending } = store
const { needRefresh: bNewVersion, updateServiceWorker: updateApp } = useRegisterSW()

type View = 'log' | 'stats' | 'cheap'
const sView = ref<View>('log')
const aViews: { value: View; label: string }[] = [{ value: 'log', label: 'Registro' }, { value: 'stats', label: 'Estadísticas' }, { value: 'cheap', label: 'Baratas' }]
const sMotion = ref<'ahead' | 'back'>('ahead') // the views are side by side, in the order of the tabs
const placeOf = (sWhich: View): number => aViews.findIndex((oView) => oView.value === sWhich)
watch(sView, (sNew, sOld) => (sMotion.value = placeOf(sNew) > placeOf(sOld) ? 'ahead' : 'back'), { flush: 'sync' })
const sToday = toDayString(new Date())
const oTank = computed(() => estimateTank(aRefuels.value, oSettings.value, sToday))
const oLast = computed(() => chronological(aRefuels.value).at(-1) ?? null)
const bInside = computed(() => sState.value === 'open' || sState.value === 'demo')

const oHero = ref<InstanceType<typeof TankHero>>()
const oTable = ref<InstanceType<typeof RefuelTable>>()
const oRefuelSheet = ref<InstanceType<typeof MorphSheet>>()
const oSettingsSheet = ref<InstanceType<typeof MorphSheet>>()
const oAddButton = ref<HTMLButtonElement>()
const oEditing = ref<Refuel | null>(null)
const sNewStation = ref('') // chosen in Baratas

/* --- Session --------------------------------------------------------------------------- */

watch(bInside, async (bNow) => {
  if (!bNow) return store.reset()
  sView.value = 'log'
  await store.init()
  if (new URLSearchParams(location.search).has('add')) {
    history.replaceState(null, '', location.pathname)
    await nextTick()
    if (oAddButton.value) openNew()
  }
  // When there is nothing better to do, leave the photo reader ready for a pump without signal
  const oLink = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (sState.value === 'open' && !oLink?.saveData) setTimeout(() => (warmUpReader(), void loadStations()), 4000)
}, { immediate: true })

const oSync = computed(() => {
  if (sState.value === 'demo') return { icon: 'cloud' as const, text: 'Ejemplo', loud: true }
  if (sStatus.value === 'offline') return { icon: 'offline' as const, text: iPending.value ? `Sin red, ${iPending.value} por enviar` : 'Sin conexión', loud: true }
  if (sStatus.value === 'error') return { icon: 'alert' as const, text: 'Sin guardar', loud: true }
  if (sStatus.value === 'saving') return { icon: 'cloud' as const, text: 'Guardando', loud: true }
  if (sStatus.value === 'loading') return { icon: 'cloud' as const, text: 'Actualizando', loud: false }
  return { icon: 'cloud' as const, text: 'Todo guardado', loud: false }
})

/* --- Notices ---------------------------------------------------------------------------- */

const oToast = ref<{ text: string; action?: { label: string; run: () => void } } | null>(null)
let iToastTimer: ReturnType<typeof setTimeout> | undefined
const notify = (sText: string, oAction?: { label: string; run: () => void }): void => {
  clearTimeout(iToastTimer)
  oToast.value = { text: sText, action: oAction }
  iToastTimer = setTimeout(() => (oToast.value = null), oAction ? 7000 : 3200)
}

/* --- Adding and editing ----------------------------------------------------------------- */

const openNew = (): void => {
  oEditing.value = null
  sNewStation.value = ''
  if (oAddButton.value) void oRefuelSheet.value?.open(oAddButton.value)
}
const openNewAt = (sStation: string, oFrom: HTMLElement): void => {
  oEditing.value = null
  sNewStation.value = sStation
  void oRefuelSheet.value?.open(oFrom)
}
const openRefuel = (oRefuel: Refuel, oRow: HTMLElement): void => {
  oEditing.value = oRefuel
  void oRefuelSheet.value?.open(oRow)
}

const save = async (oRefuel: Refuel): Promise<void> => {
  const bNew = !oEditing.value
  sView.value = 'log'
  await store.saveRefuel(oRefuel)
  await nextTick()
  // The form does not vanish: it becomes the row it has just written
  const oRow = oTable.value?.rowElement(oRefuel.id) ?? null
  if (oRow) {
    const oRect = oRow.getBoundingClientRect()
    if (oRect.top < 60 || oRect.bottom > window.innerHeight - 110) oRow.scrollIntoView({ block: 'center', behavior: 'instant' })
  }
  oRefuelSheet.value?.close(oRow)
  if (bNew) setTimeout(() => oHero.value?.pour(), 250)
}
const remove = async (sId: string): Promise<void> => {
  const oGone = aRefuels.value.find((oItem) => oItem.id === sId)
  oRefuelSheet.value?.close(oAddButton.value)
  await store.removeRefuel(sId)
  if (oGone) notify(`Borrado el del ${formatDay(oGone.date)}, ${formatNumber(oGone.total, 2)} €`, { label: 'Deshacer', run: () => { void store.saveRefuel(oGone); oToast.value = null } })
}
</script>

<template>
  <div v-if="sState === 'loading'" class="splash"></div>
  <AccessView v-else-if="!bInside" />

  <div v-else class="app">
    <TankHero ref="oHero" :tank="oTank" :last="oLast" :tank-liters="oSettings.tankLiters" :car-name="oSettings.carName" :crowded="oSync.loud">
      <div class="top">
        <button v-if="oSync.loud" type="button" class="top-sync" :title="sError || undefined" @click="sStatus === 'error' ? notify(sError) : store.sync()"><AppIcon :name="oSync.icon" :size="20" />{{ oSync.text }}</button>
        <span v-else class="sr-only" role="status">{{ oSync.text }}</span>
        <button type="button" class="top-settings press" aria-label="Ajustes" @click="oSettingsSheet?.open($event.currentTarget as HTMLElement)"><AppIcon name="settings" /></button>
      </div>
    </TankHero>

    <main class="content">
      <h1 class="sr-only">Repostajes</h1>
      <div class="bar">
        <SegmentedControl v-model="sView" class="bar-views" :options="aViews" label="Vista" />
        <button ref="oAddButton" type="button" class="add" @click="openNew"><AppIcon name="plus" />Añadir repostaje</button>
      </div>
      <Transition :name="sMotion" mode="out-in">
        <div v-if="!bReady" key="wait" class="empty"><p class="hint">{{ sStatus === 'error' ? sError : sStatus === 'offline' ? 'Sin conexión, y en este dispositivo aún no hay copia de tus datos.' : 'Abriendo tus datos…' }}</p></div>
        <CheapPanel v-else-if="sView === 'cheap'" key="cheap" :refuels="aRefuels" :settings="oSettings" @refuel="openNewAt" />
        <div v-else-if="!aRefuels.length" key="empty" class="empty">
          <p class="wide">Aún no hay repostajes</p>
          <p class="hint">Añade el primero con una foto del surtidor, o trae tu histórico desde Ajustes, en Importar.</p>
        </div>
        <RefuelTable v-else-if="sView === 'log'" key="log" ref="oTable" :refuels="aRefuels" :settings="oSettings" @select="openRefuel" />
        <StatsPanel v-else key="stats" :refuels="aRefuels" :settings="oSettings" />
      </Transition>
    </main>

    <MorphSheet ref="oRefuelSheet" :title="oEditing ? `Repostaje del ${formatDay(oEditing.date)}` : 'Nuevo repostaje'" :cover-label="oEditing ? undefined : 'Añadir repostaje'">
      <RefuelForm :refuel="oEditing" :station="sNewStation" :refuels="aRefuels" @save="save" @remove="remove" />
    </MorphSheet>
    <MorphSheet ref="oSettingsSheet" title="Ajustes">
      <SettingsForm @done="oSettingsSheet?.close()" @notify="notify" />
    </MorphSheet>
  </div>

  <div class="notices" role="status">
    <Transition name="toast">
      <p v-if="oToast" class="toast">{{ oToast.text }}<button v-if="oToast.action" type="button" @click="oToast.action.run">{{ oToast.action.label }}</button></p>
      <p v-else-if="bNewVersion" class="toast">Hay una versión nueva<button type="button" @click="updateApp()">Actualizar</button></p>
    </Transition>
  </div>
</template>

<style scoped>
.splash { min-height: 100svh; background: var(--field); }
.app { min-height: 100svh; }
.top { position: absolute; top: calc(env(safe-area-inset-top) + 10px); right: 10px; display: flex; align-items: center; gap: 4px; }
.top-settings { width: 44px; height: 44px; display: grid; place-items: center; border-radius: 22px; background: var(--field); }
.top-sync { display: flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 8px; font-size: 0.875rem; font-weight: 560; }
.content { padding: 14px 12px calc(110px + env(safe-area-inset-bottom)); }
.bar { margin-bottom: 14px; }
/* On a phone the button stays under the thumb */
.add {
  position: fixed; z-index: 5; left: 50%; bottom: calc(18px + env(safe-area-inset-bottom)); translate: -50% 0;
  display: inline-flex; align-items: center; gap: 10px; height: 58px; padding: 0 26px 0 20px; border-radius: 29px;
  background: var(--fuel); color: var(--fuel-ink); font-weight: 660; white-space: nowrap;
  box-shadow: 0 0 0 5px color-mix(in srgb, var(--ground) 82%, transparent);
  transition: transform 160ms var(--ease-soft);
}
.add:active { transform: scale(0.96); }
.empty { background: var(--paper); border-radius: 18px; padding: 40px 24px 44px; display: grid; gap: 8px; justify-items: start; }
.empty .wide { font-size: 1.5rem; line-height: 1.2; }
.ahead-enter-active, .back-enter-active { transition: transform 300ms var(--ease-soft), opacity 200ms; }
.ahead-leave-active, .back-leave-active { transition: transform 130ms ease-in, opacity 130ms; }
.ahead-enter-from, .back-leave-to { transform: translateX(26px); opacity: 0; }
.ahead-leave-to, .back-enter-from { transform: translateX(-26px); opacity: 0; }
.notices { position: fixed; z-index: 20; inset: auto 12px calc(90px + env(safe-area-inset-bottom)); display: grid; justify-items: center; pointer-events: none; }
.toast { display: flex; align-items: center; gap: 6px; min-height: 48px; padding: 4px 18px; border-radius: 14px; background: var(--ink); color: var(--ground); font-weight: 540; pointer-events: auto; }
.toast button { min-height: 40px; padding: 0 0 0 12px; font-weight: 680; color: inherit; text-decoration: underline; text-underline-offset: 4px; }
.toast-enter-active { transition: transform var(--time-snappy) var(--ease-snappy), opacity 160ms; }
.toast-leave-active { transition: transform 180ms ease-in, opacity 180ms; }
.toast-enter-from, .toast-leave-to { transform: translateY(24px); opacity: 0; }
@media (min-width: 720px) { .content { padding-inline: 24px; } }
@media (min-width: 1000px) {
  .app { display: grid; grid-template-columns: minmax(400px, 38%) minmax(0, 1fr); }
  .top { top: 20px; right: 20px; }
  .content { padding: 24px 32px 48px; max-width: 1040px; }
  .bar { display: flex; justify-content: space-between; align-items: center; gap: 16px; position: sticky; top: 0; z-index: 5; margin: -24px -32px 6px; padding: 24px 32px 14px; background: linear-gradient(var(--ground) 82%, transparent); }
  .bar-views { width: 400px; }
  .add { position: static; translate: none; height: 52px; border-radius: 15px; box-shadow: none; padding: 0 22px 0 16px; }
  .notices { bottom: 28px; }
}
@media (hover: hover) and (pointer: fine) { .add:hover { background: var(--fuel-light); } }
</style>
