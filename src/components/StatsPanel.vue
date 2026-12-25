<script setup lang="ts">
import { computed, ref } from 'vue'
import LineChart from './LineChart.vue'
import MonthBars from './MonthBars.vue'
import RollNumber from './RollNumber.vue'
import SegmentedControl from './SegmentedControl.vue'
import { DAY_MS, daysBetween, formatDay, formatLongDay, formatMonthLong, formatNumber, parseDay, toDayString } from '../domain/format'
import { splitStation } from '../domain/stations'
import { byStation, chronological, inPeriod, monthlySpend, nextRefuelDate, summarize, type Period } from '../domain/stats'
import type { Refuel, Settings } from '../domain/types'

const oProps = defineProps<{ refuels: Refuel[]; settings: Settings }>()
const sToday = toDayString(new Date())
const sPeriod = ref<Period>('12m')
const aPeriods: { value: Period; label: string }[] = [{ value: '12m', label: '12 meses' }, { value: 'year', label: 'Este año' }, { value: 'all', label: 'Todo' }]

const aPeriod = computed(() => inPeriod(oProps.refuels, sPeriod.value, sToday))
const oSummary = computed(() => summarize(oProps.refuels, aPeriod.value, oProps.settings.tankLiters, sToday))
const oOrdered = computed(() => chronological(aPeriod.value))
const oLast = computed(() => chronological(oProps.refuels).at(-1) ?? null)

/* Price */
const sPricePoint = ref<string | null>(null)
const aPricePoints = computed(() => chronological(oProps.refuels).map((oItem, iIndex) => ({ id: oItem.id, x: parseDay(oItem.date).getTime() + iIndex, y: oItem.price })))
const oRange = computed(() => ({
  from: oOrdered.value.length ? parseDay(oOrdered.value[0].date).getTime() - DAY_MS / 2 : 0,
  to: oOrdered.value.length ? parseDay(oOrdered.value.at(-1)!.date).getTime() + DAY_MS / 2 : 1,
}))
const oPriceShown = computed(() => oProps.refuels.find((oItem) => oItem.id === sPricePoint.value) ?? null)
/** What the last refuel saved, or cost, against the usual price. */
const fLastSaving = computed(() => (oLast.value && oSummary.value.avgPrice ? (oSummary.value.avgPrice - oLast.value.price) * oLast.value.liters : null))

/* Months */
const sMonth = ref<string | null>(null)
const aMonths = computed(() => monthlySpend(aPeriod.value, sToday))
const oMonthShown = computed(() => aMonths.value.find((oMonth) => oMonth.month === sMonth.value) ?? null)
const oBiggestMonth = computed(() => [...aMonths.value].sort((oLeft, oRight) => oRight.total - oLeft.total)[0] ?? null)

/* Consumption */
const sLegPoint = ref<string | null>(null)
const aLegPoints = computed(() => oSummary.value.legs.map((oLeg, iIndex) => ({ id: oLeg.refuelId, x: parseDay(oLeg.date).getTime() + iIndex, y: oLeg.consumption })))
const oLegShown = computed(() => oSummary.value.legs.find((oLeg) => oLeg.refuelId === sLegPoint.value) ?? null)

const aStations = computed(() => byStation(aPeriod.value))
const sNext = computed(() => nextRefuelDate(oProps.refuels, oProps.settings, sToday))
const iNextDays = computed(() => (sNext.value ? daysBetween(sToday, sNext.value) : null))
const sPeriodText = computed(() => ({ '12m': 'En los últimos 12 meses', year: 'En lo que va de año', all: oOrdered.value.length ? `Desde el ${formatLongDay(oOrdered.value[0].date)}` : 'En total' })[sPeriod.value])
</script>

<template>
  <div class="stats-room"><div class="stats">
    <SegmentedControl v-model="sPeriod" :options="aPeriods" label="Periodo" small />

    <p v-if="!oSummary.count" class="stats-empty hint">No hay repostajes en este periodo.</p>
    <template v-else>
      <p class="stats-lead">
        {{ sPeriodText }} has gastado <b><RollNumber :value="`${formatNumber(oSummary.spent, 2)} €`" /></b> en <b><RollNumber :value="String(oSummary.count)" /></b>
        {{ oSummary.count === 1 ? 'repostaje' : 'repostajes' }}, unos <b><RollNumber :value="`${formatNumber(oSummary.monthlyAverage)} €`" /></b> al mes.
      </p>

      <dl class="figures">
        <div>
          <dt>Consumo real</dt>
          <dd v-if="oSummary.consumption" class="wide"><RollNumber :value="formatNumber(oSummary.consumption, 2)" /><small>L/100 km</small></dd>
          <dd v-else class="hint">Hacen falta dos llenos seguidos con sus km</dd>
          <p v-if="oSummary.computerBias !== null" class="hint">El coche marca un {{ formatNumber(Math.abs(oSummary.computerBias), 1) }}&nbsp;% {{ oSummary.computerBias < 0 ? 'menos' : 'más' }}</p>
        </div>
        <div>
          <dt>Cada 100 km</dt>
          <dd v-if="oSummary.costPer100" class="wide"><RollNumber :value="formatNumber(oSummary.costPer100, 2)" /><small>€</small></dd>
          <dd v-else class="hint">Saldrá con el consumo</dd>
          <p v-if="oSummary.km" class="hint">Medido en {{ formatNumber(oSummary.km) }} km</p>
        </div>
        <div>
          <dt>Precio medio</dt>
          <dd class="wide"><RollNumber :value="formatNumber(oSummary.avgPrice ?? 0, 3)" /><small>€/L</small></dd>
          <p v-if="fLastSaving !== null" class="hint">El último te {{ fLastSaving >= 0 ? 'ahorró' : 'costó' }} {{ formatNumber(Math.abs(fLastSaving), 2) }} € {{ fLastSaving >= 0 ? '' : 'más' }}</p>
        </div>
        <div>
          <dt>Próximo repostaje</dt>
          <dd v-if="sNext" class="wide">{{ iNextDays === 0 ? 'Hoy' : formatDay(sNext, parseDay(sNext).getFullYear()) }}</dd>
          <dd v-else class="hint">Saldrá con dos llenos</dd>
          <p v-if="oSummary.daysBetweenRefuels" class="hint">Repostas cada {{ formatNumber(oSummary.daysBetweenRefuels) }} días</p>
        </div>
      </dl>

      <section v-if="oOrdered.length > 1">
        <header>
          <h3>Precio del litro</h3>
          <p v-if="oPriceShown"><b><RollNumber instant :value="`${formatNumber(oPriceShown.price, 3)} €`" /></b> el {{ formatDay(oPriceShown.date) }}{{ oPriceShown.station ? `, ${splitStation(oPriceShown.station).brand}` : '' }}</p>
          <p v-else>El más barato, el {{ formatDay(oSummary.cheapest!.date) }}. La línea de puntos es tu media.</p>
        </header>
        <LineChart v-model:selected="sPricePoint" :points="aPricePoints" :from="oRange.from" :to="oRange.to" :reference="oSummary.avgPrice" :decimals="3" label="Precio del litro en cada repostaje" />
      </section>

      <section v-if="aMonths.length > 1">
        <header>
          <h3>Gasto por mes</h3>
          <p v-if="oMonthShown"><b><RollNumber instant :value="`${formatNumber(oMonthShown.total, 2)} €`" /></b> en {{ formatMonthLong(oMonthShown.month) }}{{ oMonthShown.count ? `, ${formatNumber(oMonthShown.liters, 1)} L` : '' }}</p>
          <p v-else-if="oBiggestMonth">El que más, {{ formatMonthLong(oBiggestMonth.month) }}: {{ formatNumber(oBiggestMonth.total, 2) }} €.</p>
        </header>
        <MonthBars v-model:selected="sMonth" :months="aMonths" />
      </section>

      <section>
        <header>
          <h3>Consumo de cada depósito</h3>
          <p v-if="oLegShown"><b><RollNumber instant :value="`${formatNumber(oLegShown.consumption, 2)} L/100 km`" /></b> hasta el {{ formatDay(oLegShown.date) }}, {{ formatNumber(oLegShown.km) }} km</p>
          <p v-else-if="aLegPoints.length > 1">Litros cada 100 km, medidos de lleno a lleno.</p>
          <p v-else-if="aLegPoints.length === 1">Solo hay un depósito medido: {{ formatNumber(aLegPoints[0].y, 2) }} L/100 km. La gráfica empieza con el siguiente lleno en el que apuntes los km.</p>
          <p v-else>Apunta los km cada vez que llenes el depósito y aquí verás cuánto gasta de verdad.</p>
        </header>
        <LineChart v-if="aLegPoints.length > 1" v-model:selected="sLegPoint" :points="aLegPoints" :from="aLegPoints[0].x" :to="aLegPoints[aLegPoints.length - 1].x" :reference="oSummary.consumption" :decimals="2" label="Consumo de cada depósito" />
      </section>

      <section v-if="aStations.length">
        <header><h3>Gasolineras</h3><p>De más barata a más cara, por precio medio.</p></header>
        <ol class="stations">
          <li v-for="oStation in aStations" :key="oStation.station">
            <span>{{ splitStation(oStation.station).brand }}<small v-if="splitStation(oStation.station).place" class="hint">{{ splitStation(oStation.station).place }}</small></span><span class="hint">{{ oStation.count }} {{ oStation.count === 1 ? 'vez' : 'veces' }}</span><b>{{ formatNumber(oStation.avgPrice, 3) }} €/L</b>
          </li>
        </ol>
      </section>
    </template>
  </div></div>
</template>

<style scoped>
.stats-room { container-type: inline-size; }
.stats { --series: var(--focus); background: var(--paper); border-radius: 18px; padding: var(--edge); display: grid; gap: 26px; grid-template-columns: minmax(0, 1fr); }
.stats-lead { font-size: 1.3125rem; line-height: 1.4; font-weight: 480; text-wrap: pretty; }
.stats-lead b { font-weight: 700; }
.figures { display: grid; grid-template-columns: 1fr 1fr; border-top: 1px solid var(--line); }
.figures > div { padding: 14px 12px 14px 0; border-bottom: 1px solid var(--line); }
.figures > div:nth-child(even) { padding-left: 14px; padding-right: 0; border-left: 1px solid var(--line); }
.figures dt { font-size: 0.9375rem; font-weight: 540; color: var(--ink-soft); }
.figures dd { font-size: 1.75rem; line-height: 1.25; white-space: nowrap; }
.figures dd small { font-size: 0.875rem; font-weight: 560; font-stretch: 100%; letter-spacing: 0; margin-left: 6px; color: var(--ink-soft); }
.figures dd.hint { font-size: 0.9375rem; line-height: 1.35; white-space: normal; padding-top: 4px; }
section { display: grid; gap: 10px; min-width: 0; }
section header { min-height: 3.1rem; }
h3 { font-size: 1.125rem; font-weight: 680; }
section header p { color: var(--ink-soft); font-size: 0.9375rem; text-wrap: pretty; }
section header b { color: var(--ink); font-weight: 680; }
.stations { list-style: none; margin: 0; padding: 0; }
.stations li { display: grid; grid-template-columns: 1fr auto 6.5rem; gap: 12px; align-items: baseline; padding: 10px 0; border-top: 1px solid var(--line); }
.stations small { display: block; }
.stations b { font-weight: 640; text-align: right; }
@media (min-width: 720px) { .stats { padding: 28px; } }
@container (min-width: 700px) {
  .figures { grid-template-columns: repeat(4, 1fr); }
  .figures > div { padding-inline: 16px 12px !important; border-left: 1px solid var(--line); }
  .figures > div:first-child { border-left: 0; padding-left: 0 !important; }
}
@media (min-width: 1360px) { .figures dd { font-size: 2.125rem; } }
</style>
