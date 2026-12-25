<script setup lang="ts">
/* Every petrol station around, by distance and price. The line is what the way there and
   back is worth: below it a stop saves money, above it does not. Changing the litres or the
   radius makes the axes and the line travel, on springs, and the points with them. */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { formatNumber } from '../domain/format'
import { breakEvenPrice, type Offer } from '../domain/prices'
import { loop, reducedMotion, Spring, springs, tick } from '../motion/spring'

const oProps = defineProps<{ offers: Offer[]; average: number; radius: number; liters: number; consumption: number; best: string | null }>()
const sSelected = defineModel<string | null>('selected', { default: null })

const HEIGHT = 236
const PAD = { top: 22, bottom: 26, side: 12 }
const oBox = ref<HTMLElement>()
const iWidth = ref(320)

const goal = () => {
  const aPrices = oProps.offers.map((oOffer) => oOffer.price)
  const fLow = Math.min(...aPrices, oProps.average)
  const fHigh = Math.max(...aPrices, oProps.average)
  const fRoom = Math.max((fHigh - fLow) * 0.09, 0.008)
  return { x1: oProps.radius, y0: fLow - fRoom * 1.6, y1: fHigh + fRoom, average: oProps.average, liters: oProps.liters }
}
type Axis = keyof ReturnType<typeof goal>
const oStart = goal()
const oView = reactive({ ...oStart })
const mSprings = Object.fromEntries(Object.entries(oStart).map(([sKey, fValue]) => [sKey, new Spring(fValue, springs.chart)])) as Record<Axis, Spring>
const aAxes = Object.keys(oStart) as Axis[]
let fnStop: (() => void) | null = null
watch(goal, (oGoal) => {
  fnStop?.()
  if (reducedMotion()) {
    for (const sKey of aAxes) mSprings[sKey].set((oView[sKey] = oGoal[sKey]))
    return
  }
  for (const sKey of aAxes) mSprings[sKey].target = oGoal[sKey]
  fnStop = loop((fSeconds) => {
    let bMoving = false
    for (const sKey of aAxes) {
      mSprings[sKey].step(fSeconds)
      oView[sKey] = mSprings[sKey].value
      if (!mSprings[sKey].isSettled(sKey === 'x1' || sKey === 'liters' ? 0.01 : 0.0002)) bMoving = true
    }
    return bMoving
  })
}, { deep: true })

const toX = (km: number): number => PAD.side + (km / Math.max(0.1, oView.x1)) * (iWidth.value - PAD.side * 2)
const toY = (fPrice: number): number => HEIGHT - PAD.bottom - ((fPrice - oView.y0) / Math.max(1e-6, oView.y1 - oView.y0)) * (HEIGHT - PAD.top - PAD.bottom)

const aDots = computed(() => oProps.offers.map((oOffer) => ({ ...oOffer, px: toX(oOffer.km), py: toY(oOffer.price) })))
const aCurve = computed(() => Array.from({ length: 25 }, (_, iStep) => {
  const km = (oView.x1 * iStep) / 24
  return `${toX(km).toFixed(1)} ${Math.min(HEIGHT - PAD.bottom, toY(breakEvenPrice(oView.average, km, Math.max(1, oView.liters), oProps.consumption))).toFixed(1)}`
}))
const sCurve = computed(() => `M${aCurve.value.join('L')}`)
const sSavings = computed(() => `${sCurve.value}L${iWidth.value - PAD.side} ${HEIGHT - PAD.bottom}L${PAD.side} ${HEIGHT - PAD.bottom}Z`)
const oChosen = computed(() => aDots.value.find((oDot) => oDot.label === sSelected.value) ?? null)
const oBest = computed(() => aDots.value.find((oDot) => oDot.label === oProps.best) ?? null)

const choose = (sLabel: string | null): void => {
  if (sLabel === sSelected.value) return
  sSelected.value = sLabel
  if (sLabel) tick(4)
}
const onPoint = (oEvent: PointerEvent): void => {
  const oRect = (oBox.value as HTMLElement).getBoundingClientRect()
  const fX = oEvent.clientX - oRect.left
  const fY = oEvent.clientY - oRect.top
  let oNearest: { label: string; far: number } | null = null
  for (const oDot of aDots.value) {
    const far = Math.hypot(oDot.px - fX, oDot.py - fY)
    if (!oNearest || far < oNearest.far) oNearest = { label: oDot.label, far }
  }
  choose(oNearest && oNearest.far < 60 ? oNearest.label : null)
}
/* Along the way out from where you are */
const onKey = (oEvent: KeyboardEvent): void => {
  const iStep = { ArrowRight: 1, ArrowLeft: -1 }[oEvent.key]
  if (!iStep || !aDots.value.length) return
  oEvent.preventDefault()
  const aByDistance = [...aDots.value].sort((oLeft, oRight) => oLeft.km - oRight.km)
  const iNow = aByDistance.findIndex((oDot) => oDot.label === sSelected.value)
  choose(aByDistance[Math.min(aByDistance.length - 1, Math.max(0, iNow + iStep))].label)
}

let oObserver: ResizeObserver | null = null
onMounted(() => {
  oObserver = new ResizeObserver(([oEntry]) => (iWidth.value = oEntry.contentRect.width))
  oObserver.observe(oBox.value as HTMLElement)
})
onBeforeUnmount(() => {
  oObserver?.disconnect()
  fnStop?.()
})
</script>

<template>
  <div
    ref="oBox" class="cloud" tabindex="0" role="slider" aria-label="Gasolineras por distancia y precio" aria-valuemin="0" :aria-valuemax="radius" :aria-valuenow="oChosen ? Math.round(oChosen.km * 10) / 10 : 0"
    :aria-valuetext="oChosen ? `${oChosen.brand}, ${formatNumber(oChosen.price, 3)} euros, a ${formatNumber(oChosen.km, 1)} km` : `${offers.length} gasolineras`"
    @pointerdown="onPoint" @pointermove="onPoint" @pointerleave="choose(null)" @pointercancel="choose(null)" @keydown="onKey" @blur="choose(null)"
  >
    <svg :width="iWidth" :height="HEIGHT" :viewBox="`0 0 ${iWidth} ${HEIGHT}`" aria-hidden="true">
      <path class="cloud-savings" :d="sSavings" />
      <circle v-for="oDot in aDots" :key="oDot.label" class="cloud-dot" :class="{ 'is-saving': oDot.saving > 0 }" :cx="oDot.px" :cy="oDot.py" :r="offers.length > 150 ? 3.5 : 4.5" :style="{ animationDelay: `${Math.round((oDot.km / radius) * 520)}ms` }" />
      <path class="cloud-line" :d="sCurve" />
      <text class="cloud-label" :x="PAD.side" :y="toY(oView.average) - 8">Media, {{ formatNumber(average, 3) }}</text>
      <circle v-if="oBest" class="cloud-best" :cx="oBest.px" :cy="oBest.py" r="7" />
      <template v-if="oChosen">
        <line class="cloud-hair" :x1="oChosen.px" :x2="oChosen.px" :y1="oChosen.py + 9" :y2="HEIGHT - PAD.bottom" />
        <circle class="cloud-chosen" :cx="oChosen.px" :cy="oChosen.py" r="8" />
      </template>
      <text class="cloud-axis" :x="PAD.side" :y="HEIGHT - 5">Aquí</text>
      <text class="cloud-axis" :x="iWidth - PAD.side" :y="HEIGHT - 5" text-anchor="end">{{ radius }} km</text>
    </svg>
  </div>
</template>

<style scoped>
.cloud { touch-action: pan-y; cursor: crosshair; user-select: none; -webkit-user-select: none; border-radius: 8px; overflow: hidden; }
.cloud svg { display: block; }
.cloud-savings { fill: color-mix(in srgb, var(--cheap) 13%, transparent); }
.cloud-line { fill: none; stroke: var(--cheap); stroke-width: 2; stroke-linecap: round; }
.cloud-dot { fill: color-mix(in srgb, var(--ink-soft) 55%, var(--paper)); stroke: var(--paper); stroke-width: 1; transform-box: fill-box; transform-origin: center; animation: land 420ms var(--ease-snappy) backwards; }
.cloud-dot.is-saving { fill: var(--cheap); }
@keyframes land { from { opacity: 0; transform: scale(0); } }
.cloud-best { fill: var(--fuel); stroke: var(--paper); stroke-width: 2.5; }
.cloud-chosen { fill: var(--focus); stroke: var(--paper); stroke-width: 2.5; }
.cloud-hair { stroke: var(--ink-soft); stroke-width: 1.5; stroke-dasharray: 1 5; stroke-linecap: round; }
.cloud-label { font-size: 13px; font-weight: 640; fill: var(--ink); paint-order: stroke; stroke: var(--paper); stroke-width: 4px; stroke-linejoin: round; }
.cloud-axis { font-size: 12.5px; fill: var(--ink-soft); }
</style>
