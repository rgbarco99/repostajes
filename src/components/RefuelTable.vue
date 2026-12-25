<script setup lang="ts">
/* The log comes out like a pump receipt: line by line from the slot, the newest one last,
   and "see more" keeps feeding paper from below. */
import { computed, nextTick, onMounted, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import FixedNumber from './FixedNumber.vue'
import { formatDay, formatLongDay, formatNumber } from '../domain/format'
import { splitStation } from '../domain/stations'
import { averagePrice, findDoubtfulReadings, tankLegs } from '../domain/stats'
import type { Refuel, Settings } from '../domain/types'
import { reducedMotion } from '../motion/spring'

const VISIBLE_ROWS = 15
const oProps = defineProps<{ refuels: Refuel[]; settings: Settings }>()
const oEmit = defineEmits<{ select: [oRefuel: Refuel, oRow: HTMLElement] }>()

const bExpanded = ref(false)
const oPaper = ref<HTMLElement>()

const oDoubtful = computed(() => findDoubtfulReadings(oProps.refuels, oProps.settings.tankLiters))
const mLegs = computed(() => new Map(tankLegs(oProps.refuels, oProps.settings.tankLiters).map((oLeg) => [oLeg.refuelId, oLeg])))
const oPriceScale = computed(() => {
  const aPrices = oProps.refuels.map((oRefuel) => oRefuel.price)
  const fLow = Math.min(...aPrices)
  const fHigh = Math.max(...aPrices)
  return { fLow, fHigh, fSpan: Math.max(0.001, fHigh - fLow), fAverage: averagePrice(oProps.refuels) ?? 0 }
})
const aRows = computed(() =>
  (bExpanded.value ? oProps.refuels : oProps.refuels.slice(0, VISIBLE_ROWS)).map((oRefuel) => ({
    refuel: oRefuel,
    leg: mLegs.value.get(oRefuel.id) ?? null,
    doubtful: oDoubtful.value.has(oRefuel.id),
    ...splitStation(oRefuel.station),
    pricePlace: (oRefuel.price - oPriceScale.value.fLow) / oPriceScale.value.fSpan,
  })),
)
const iHidden = computed(() => Math.max(0, oProps.refuels.length - VISIBLE_ROWS))

const lineSteps = (aTops: number[], iFrom: number, iTo: number): { offset: number; top: number }[] => {
  // Each line jumps and rests a little, as a printer feeds paper
  const aLines = aTops.slice(iFrom, iTo + 1)
  const iCount = Math.max(1, aLines.length - 1)
  return aLines.flatMap((top, iIndex) =>
    iIndex === 0 ? [{ offset: 0, top }] : [{ offset: (iIndex - 0.35) / iCount, top }, { offset: iIndex / iCount, top }],
  )
}
const rowTops = (): number[] => {
  const oBox = oPaper.value!.getBoundingClientRect()
  return [0, ...[...oPaper.value!.querySelectorAll('tbody tr')].map((oRow) => oRow.getBoundingClientRect().bottom - oBox.top), oBox.height]
}

const print = (): void => {
  if (reducedMotion() || !oPaper.value) return
  const aTops = rowTops()
  const iHeight = aTops.at(-1) as number
  // Only what fits on screen is worth the wait
  const iVisible = Math.min(aTops.length - 1, 14)
  const aSteps = lineSteps(aTops, 0, iVisible)
  oPaper.value.animate(
    aSteps.map(({ offset: fOffset, top: fTop }) => ({ offset: fOffset, transform: `translateY(${(fTop / aTops[iVisible] - 1) * Math.min(iHeight, aTops[iVisible])}px)` })),
    { duration: 170 + iVisible * 62, easing: 'linear', fill: 'backwards' },
  )
}
onMounted(print)

const toggle = async (): Promise<void> => {
  const aBefore = rowTops()
  const iBefore = aBefore.at(-1) as number
  if (bExpanded.value) {
    // The paper goes back up before the rows disappear
    const iKeep = aBefore[VISIBLE_ROWS] + (iBefore - aBefore.at(-2)!)
    if (!reducedMotion()) {
      await oPaper.value!.animate([{ height: `${iBefore}px` }, { height: `${iKeep}px` }], { duration: 380, easing: 'cubic-bezier(.6,0,.2,1)' }).finished
    }
    bExpanded.value = false
    return
  }
  bExpanded.value = true
  await nextTick()
  if (reducedMotion()) return
  const aAfter = rowTops()
  const iExtra = aAfter.length - 1 - VISIBLE_ROWS
  const aSteps = lineSteps(aAfter, VISIBLE_ROWS, aAfter.length - 1)
  oPaper.value!.animate(aSteps.map(({ offset: fOffset, top: fTop }) => ({ offset: fOffset, height: `${Math.max(fTop, iBefore)}px` })), { duration: Math.min(1100, 160 + iExtra * 55), easing: 'linear' })
}

const rowElement = (sId: string): HTMLElement | null => oPaper.value?.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(sId)}"]`) ?? null
const onRow = (oRefuel: Refuel, oEvent: Event): void => oEmit('select', oRefuel, (oEvent.currentTarget as HTMLElement).closest('tr') as HTMLElement)
defineExpose({ rowElement })
</script>

<template>
  <div class="log">
    <div class="log-slot">
      <div ref="oPaper" class="log-paper">
        <table>
          <caption class="sr-only">Repostajes, del más reciente al más antiguo</caption>
          <thead>
            <tr>
              <th scope="col">Fecha</th><th scope="col">Total</th><th scope="col">Litros</th><th scope="col">€/L</th>
              <th scope="col"><abbr title="Consumo real entre dos depósitos llenos">L/100</abbr></th>
              <th scope="col" class="wide-only">Km</th><th scope="col" class="wide-only">Recorridos</th><th scope="col" class="wide-only is-text">Gasolinera</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="oRow in aRows" :key="oRow.refuel.id" :data-id="oRow.refuel.id" data-morph="paper">
              <th scope="row">
                <button type="button" :aria-label="`Editar el repostaje del ${formatLongDay(oRow.refuel.date)}`" @click="onRow(oRow.refuel, $event)">{{ formatDay(oRow.refuel.date) }}</button>
                <small class="narrow-only">
                  <template v-if="oRow.refuel.odometer !== null">
                    <span :class="{ 'is-doubtful': oRow.doubtful }"><FixedNumber :value="formatNumber(oRow.refuel.odometer)" /> km</span>
                  </template>
                  <template v-else-if="oRow.brand">{{ oRow.brand }}</template>
                </small>
              </th>
              <td class="is-main"><FixedNumber :value="formatNumber(oRow.refuel.total, 2)" /><span class="unit"> €</span></td>
              <td><FixedNumber :value="formatNumber(oRow.refuel.liters, 2)" /></td>
              <td>
                <FixedNumber :value="formatNumber(oRow.refuel.price, 3)" />
                <span class="scale" :title="`Entre ${formatNumber(oPriceScale.fLow, 3)} y ${formatNumber(oPriceScale.fHigh, 3)} €/L, tus extremos`"><i :class="oRow.refuel.price <= oPriceScale.fAverage ? 'is-cheap' : 'is-dear'" :style="{ left: `${oRow.pricePlace * 100}%` }"></i></span>
              </td>
              <td>
                <template v-if="oRow.leg"><FixedNumber :value="formatNumber(oRow.leg.consumption, 1)" /></template>
                <span v-else class="is-missing" :title="oRow.refuel.full ? 'Faltan los km de este lleno o del anterior' : 'No se llenó el depósito'">–</span>
              </td>
              <td class="wide-only">
                <span v-if="oRow.refuel.odometer !== null" :class="{ 'is-doubtful': oRow.doubtful }"><FixedNumber :value="formatNumber(oRow.refuel.odometer)" /></span>
                <span v-else class="is-missing">–</span>
              </td>
              <td class="wide-only"><template v-if="oRow.leg"><FixedNumber :value="formatNumber(oRow.leg.km)" /></template><span v-else class="is-missing">–</span></td>
              <td class="wide-only is-text is-station">{{ oRow.brand }}<small v-if="oRow.place">{{ oRow.place }}</small></td>
            </tr>
          </tbody>
        </table>
        <p v-if="oDoubtful.size" class="log-note hint"><AppIcon name="alert" :size="18" />Los km tachados no cuadran con los litros repostados. No cuentan para el consumo; toca la fila para corregirlos.</p>
      </div>
    </div>
    <button v-if="iHidden" type="button" class="button button--plain log-more" :aria-expanded="bExpanded" @click="toggle">
      {{ bExpanded ? 'Ver solo los últimos 15' : `Ver ${iHidden} más` }}<AppIcon name="chevron" :size="20" :class="{ 'is-turned': bExpanded }" />
    </button>
  </div>
</template>

<style scoped>
/* Columns depend on the room the table has, not on the window */
.log { container-type: inline-size; }
.log-slot { overflow: hidden; padding: 0 10px; margin: 0 -10px; }
.log-paper {
  background: var(--paper); padding: 6px 0 22px; overflow: hidden;
  /* Torn edge of the paper roll */
  --tooth: 7px;
  mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% 100% / calc(2 * var(--tooth)) 51% repeat-x, linear-gradient(#000 0 0) top / 100% 50% no-repeat;
  -webkit-mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% 100% / calc(2 * var(--tooth)) 51% repeat-x, linear-gradient(#000 0 0) top / 100% 50% no-repeat;
}
table { width: 100%; border-collapse: collapse; }
th, td { text-align: right; padding: 10px 6px; font-weight: 480; vertical-align: top; white-space: nowrap; }
th:first-child { text-align: left; padding-left: var(--edge); }
td:last-child, th:last-child, tr > :nth-child(5) { padding-right: var(--edge); }
.is-text { text-align: left !important; }
thead th { font-size: 0.8125rem; font-weight: 540; color: var(--ink-soft); padding-block: 12px 8px; }
thead abbr { text-decoration: none; }
tbody tr { position: relative; border-top: 1px solid var(--line); }
tbody th { font-weight: 560; }
tbody th button { font-weight: inherit; text-align: left; }
/* The whole row is the button */
tbody th button::after { content: ''; position: absolute; inset: 0; }
tbody th button:focus-visible { outline: none; }
tbody tr:has(button:focus-visible) { outline: 3px solid var(--focus); outline-offset: -3px; }
tbody tr:active { background: var(--hover); }
small { display: block; font-size: 0.8125rem; font-weight: 440; color: var(--ink-soft); min-height: 1.2em; }
.is-station { max-width: 15rem; overflow: hidden; text-overflow: ellipsis; }
.is-station small { overflow: hidden; text-overflow: ellipsis; }
.is-main { font-weight: 680; }
.unit { font-weight: 480; }
.is-missing { color: var(--ink-soft); }
.is-doubtful { position: relative; }
.is-doubtful::after { content: ''; position: absolute; inset: 50% -2px auto; height: 2px; background: var(--dear); }
.scale { position: relative; display: block; width: 44px; height: 2px; margin: 7px 0 0 auto; background: var(--line); border-radius: 1px; }
.scale i { position: absolute; top: 50%; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 50%; }
.is-cheap { background: var(--cheap); }
.is-dear { background: var(--dear); }
.wide-only { display: none; }
.log-note { display: flex; gap: 8px; padding: 14px var(--edge) 0; border-top: 1px solid var(--line); }
.log-note svg { flex: none; margin-top: 1px; color: var(--dear); }
.log-more { display: flex; margin: 8px auto 0; }
.log-more svg { transition: transform var(--time-snappy) var(--ease-snappy); }
.is-turned { transform: rotate(180deg); }
@media (hover: hover) and (pointer: fine) { tbody tr:hover { background: var(--hover); } }
@container (max-width: 350px) { th, td { padding-inline: 4px; font-size: 0.9375rem; } .unit { display: none; } }
@container (min-width: 660px) {
  .wide-only { display: table-cell; }
  .narrow-only { display: none; }
  tr > :nth-child(5) { padding-right: 6px; }
  th, td { padding: 13px 10px; }
}
</style>
