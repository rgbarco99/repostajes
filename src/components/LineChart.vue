<script setup lang="ts">
/* Line over time. Changing the period does not swap one drawing for another: the axes
   travel, on springs, from the old range to the new one, and the points with them.
   Sliding a finger (or the arrow keys) goes from point to point. */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { formatDay, formatNumber, toDayString } from '../domain/format'
import { clamp, loop, reducedMotion, Spring, springs, tick } from '../motion/spring'

export interface ChartPoint {
  id: string
  x: number // milliseconds
  y: number
}
const oProps = defineProps<{ points: ChartPoint[]; from: number; to: number; reference: number | null; decimals: number; label: string }>()
const sSelected = defineModel<string | null>('selected', { default: null })

const HEIGHT = 190
const PAD = { top: 26, bottom: 26, side: 10 }
const oBox = ref<HTMLElement>()
const iWidth = ref(320)

const aInside = computed(() => oProps.points.filter((oPoint) => oPoint.x >= oProps.from && oPoint.x <= oProps.to))
const goal = () => {
  const aY = (aInside.value.length ? aInside.value : oProps.points).map((oPoint) => oPoint.y)
  const fLow = Math.min(...aY)
  const fHigh = Math.max(...aY)
  const fRoom = Math.max((fHigh - fLow) * 0.12, 10 ** -oProps.decimals * 2)
  const aX = aInside.value.map((oPoint) => oPoint.x)
  // The line fills the width: empty months at the ends say nothing
  const fFirst = aX.length > 1 ? aX[0] : oProps.from
  const fLast = aX.length > 1 ? (aX.at(-1) as number) : oProps.to
  return { x0: fFirst, x1: fLast, y0: fLow - fRoom, y1: fHigh + fRoom }
}
const oStart = goal()
const oView = reactive({ ...oStart, hair: 0 })
const mSprings = Object.fromEntries(Object.entries(oStart).map(([sKey, fValue]) => [sKey, new Spring(fValue, springs.chart)])) as Record<keyof typeof oStart, Spring>
let fnStop: (() => void) | null = null

watch(goal, (oGoal) => {
  const aKeys = Object.keys(oGoal) as (keyof typeof oGoal)[]
  if (reducedMotion()) {
    for (const sKey of aKeys) {
      mSprings[sKey].set(oGoal[sKey])
      oView[sKey] = oGoal[sKey]
    }
    return
  }
  for (const sKey of aKeys) mSprings[sKey].target = oGoal[sKey]
  fnStop?.()
  fnStop = loop((fSeconds) => {
    let bMoving = false
    for (const sKey of aKeys) {
      const oSpring = mSprings[sKey]
      oSpring.step(fSeconds)
      oView[sKey] = oSpring.value
      const fScale = sKey.startsWith('x') ? Math.abs(oGoal.x1 - oGoal.x0) : Math.abs(oGoal.y1 - oGoal.y0)
      if (!oSpring.isSettled(fScale * 0.0008)) bMoving = true
    }
    return bMoving
  })
}, { deep: true })

const toX = (fX: number): number => PAD.side + ((fX - oView.x0) / Math.max(1, oView.x1 - oView.x0)) * (iWidth.value - PAD.side * 2)
const toY = (fY: number): number => HEIGHT - PAD.bottom - ((fY - oView.y0) / Math.max(1e-6, oView.y1 - oView.y0)) * (HEIGHT - PAD.top - PAD.bottom)

const aPlaced = computed(() => oProps.points.map((oPoint) => ({ ...oPoint, px: toX(oPoint.x), py: toY(oPoint.y) })))
const sPath = computed(() => aPlaced.value.map((oPoint, iIndex) => `${iIndex ? 'L' : 'M'}${oPoint.px.toFixed(1)} ${oPoint.py.toFixed(1)}`).join(''))
const oChosen = computed(() => aPlaced.value.find((oPoint) => oPoint.id === sSelected.value) ?? null)
/* Only the extremes carry their value */
const aExtremes = computed(() => {
  const aSorted = aPlaced.value.filter((oPoint) => aInside.value.some((oInside) => oInside.id === oPoint.id)).sort((oLeft, oRight) => oLeft.y - oRight.y)
  if (aSorted.length < 2) return aSorted.map((oPoint) => ({ ...oPoint, below: false }))
  return [{ ...aSorted[0], below: true }, { ...(aSorted.at(-1) as (typeof aSorted)[number]), below: false }]
})
const anchorOf = (fX: number): 'start' | 'middle' | 'end' => (fX < 34 ? 'start' : fX > iWidth.value - 34 ? 'end' : 'middle')
const dayOf = (iTime: number): string => formatDay(toDayString(new Date(iTime)))

const choose = (sId: string | null): void => {
  if (sId === sSelected.value) return
  sSelected.value = sId
  if (sId) tick(4)
}
const onPoint = (oEvent: PointerEvent): void => {
  if (oEvent.pointerType !== 'mouse' && oEvent.type === 'pointermove' && !oEvent.isPrimary) return
  const fX = oEvent.clientX - (oBox.value as HTMLElement).getBoundingClientRect().left
  const aCandidates = aPlaced.value.filter((oPoint) => oPoint.px > -2 && oPoint.px < iWidth.value + 2)
  if (!aCandidates.length) return
  choose(aCandidates.reduce((oBest, oPoint) => (Math.abs(oPoint.px - fX) < Math.abs(oBest.px - fX) ? oPoint : oBest)).id)
}
const onKey = (oEvent: KeyboardEvent): void => {
  const iStep = { ArrowRight: 1, ArrowLeft: -1 }[oEvent.key]
  if (!iStep || !aInside.value.length) return
  oEvent.preventDefault()
  const iNow = aInside.value.findIndex((oPoint) => oPoint.id === sSelected.value)
  choose(aInside.value[iNow < 0 ? aInside.value.length - 1 : clamp(iNow + iStep, 0, aInside.value.length - 1)].id)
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
    ref="oBox" class="line" tabindex="0" role="slider" :aria-label="label" :aria-valuenow="oChosen ? aInside.findIndex((oPoint) => oPoint.id === oChosen?.id) + 1 : aInside.length" aria-valuemin="1" :aria-valuemax="Math.max(1, aInside.length)"
    :aria-valuetext="oChosen ? `${dayOf(oChosen.x)}, ${formatNumber(oChosen.y, decimals)}` : undefined"
    @pointerdown="onPoint" @pointermove="onPoint" @pointerleave="choose(null)" @pointercancel="choose(null)" @keydown="onKey" @blur="choose(null)"
  >
    <svg :width="iWidth" :height="HEIGHT" :viewBox="`0 0 ${iWidth} ${HEIGHT}`" aria-hidden="true">
      <g v-if="reference !== null">
        <line class="line-reference" x1="0" :x2="iWidth" :y1="toY(reference)" :y2="toY(reference)" />
      </g>
      <path class="line-path" :d="sPath" />
      <line v-if="oChosen" class="line-hair" :style="{ transform: `translateX(${oChosen.px}px)` }" x1="0" x2="0" :y1="PAD.top - 14" :y2="HEIGHT - PAD.bottom + 6" />
      <circle v-for="oPoint in aPlaced" :key="oPoint.id" class="line-dot" :class="{ 'is-on': oPoint.id === sSelected }" :cx="oPoint.px" :cy="oPoint.py" :r="oPoint.id === sSelected ? 7 : aInside.length > 30 ? 2.5 : 4" />
      <g v-if="!oChosen">
        <text v-for="oPoint in aExtremes" :key="oPoint.id" class="line-value" :x="oPoint.px" :y="oPoint.py + (oPoint.below ? 20 : -11)" :text-anchor="anchorOf(oPoint.px)">{{ formatNumber(oPoint.y, decimals) }}</text>
      </g>
      <template v-if="aInside.length > 1">
        <text class="line-axis" x="0" :y="HEIGHT - 3">{{ dayOf(aInside[0].x) }}</text>
        <text class="line-axis" :x="iWidth" :y="HEIGHT - 3" text-anchor="end">{{ dayOf(aInside[aInside.length - 1].x) }}</text>
      </template>
    </svg>
  </div>
</template>

<style scoped>
.line { touch-action: pan-y; cursor: crosshair; user-select: none; -webkit-user-select: none; border-radius: 8px; overflow: hidden; }
.line svg { display: block; overflow: visible; }
.line-path { fill: none; stroke: var(--series); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.line-reference { stroke: var(--ink-soft); stroke-width: 1.5; stroke-dasharray: 1 6; stroke-linecap: round; }
.line-dot { fill: var(--series); stroke: var(--paper); stroke-width: 2; transition: r 180ms var(--ease-soft), fill 120ms; }
.line-dot.is-on { fill: var(--fuel-deep); }
.line-hair { stroke: var(--ink-soft); stroke-width: 1.5; transition: transform 160ms var(--ease-soft); }
.line-value { font-size: 13px; font-weight: 640; fill: var(--ink); paint-order: stroke; stroke: var(--paper); stroke-width: 4px; stroke-linejoin: round; }
.line-axis { font-size: 12.5px; fill: var(--ink-soft); }
</style>
