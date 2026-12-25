<script setup lang="ts">
/* Spending per month. The bars rise once, when they first come into view. */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { formatEuro, formatMonthLong, formatMonthShort } from '../domain/format'
import type { MonthSpend } from '../domain/stats'
import { clamp, tick } from '../motion/spring'

const oProps = defineProps<{ months: MonthSpend[] }>()
const sSelected = defineModel<string | null>('selected', { default: null })
const oBox = ref<HTMLElement>()
const bShown = ref(false)
const fHighest = computed(() => Math.max(1, ...oProps.months.map((oMonth) => oMonth.total)))
const iLabelEvery = computed(() => Math.max(1, Math.ceil(oProps.months.length / 7)))

const choose = (sMonth: string | null): void => {
  if (sMonth && sMonth !== sSelected.value) tick(4)
  sSelected.value = sMonth
}
const onPoint = (oEvent: PointerEvent): void => {
  const oRect = (oBox.value as HTMLElement).getBoundingClientRect()
  const iIndex = clamp(Math.floor(((oEvent.clientX - oRect.left) / oRect.width) * oProps.months.length), 0, oProps.months.length - 1)
  choose(oProps.months[iIndex].month)
}
const onKey = (oEvent: KeyboardEvent): void => {
  const iStep = { ArrowRight: 1, ArrowLeft: -1 }[oEvent.key]
  if (!iStep) return
  oEvent.preventDefault()
  const iNow = oProps.months.findIndex((oMonth) => oMonth.month === sSelected.value)
  choose(oProps.months[iNow < 0 ? oProps.months.length - 1 : clamp(iNow + iStep, 0, oProps.months.length - 1)].month)
}
const oChosen = computed(() => oProps.months.find((oMonth) => oMonth.month === sSelected.value))
let oObserver: IntersectionObserver | null = null
onMounted(() => {
  oObserver = new IntersectionObserver(([oEntry]) => {
    if (!oEntry.isIntersecting) return
    bShown.value = true
    oObserver?.disconnect()
  }, { threshold: 0.35 })
  oObserver.observe(oBox.value as HTMLElement)
})
onBeforeUnmount(() => oObserver?.disconnect())
</script>

<template>
  <div
    ref="oBox" class="bars" tabindex="0" role="slider" aria-label="Gasto por mes" aria-valuemin="1" :aria-valuemax="months.length" :aria-valuenow="oChosen ? months.indexOf(oChosen) + 1 : months.length"
    :aria-valuetext="oChosen ? `${formatMonthLong(oChosen.month)}, ${formatEuro(oChosen.total)}` : undefined"
    @pointerdown="onPoint" @pointermove="onPoint" @pointerleave="choose(null)" @pointercancel="choose(null)" @keydown="onKey" @blur="choose(null)"
  >
    <div v-for="(oMonth, iIndex) in months" :key="oMonth.month" class="bars-month" :class="{ 'is-on': oMonth.month === sSelected, 'is-off': sSelected && oMonth.month !== sSelected }">
      <div class="bars-track"><i :style="{ height: bShown ? `${(oMonth.total / fHighest) * 100}%` : '0%', transitionDelay: bShown && !sSelected ? `${Math.min(iIndex * 22, 420)}ms` : '0ms' }"></i></div>
      <span v-if="(months.length - 1 - iIndex) % iLabelEvery === 0">{{ formatMonthShort(oMonth.month) }}</span>
    </div>
  </div>
</template>

<style scoped>
.bars { display: flex; height: 180px; touch-action: pan-y; cursor: crosshair; user-select: none; -webkit-user-select: none; border-radius: 8px; }
.bars-month { position: relative; flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; padding-bottom: 24px; }
.bars-track { flex: 1; width: 100%; display: flex; align-items: flex-end; justify-content: center; border-bottom: 1.5px solid var(--line); }
.bars-track i { width: min(calc(100% - 3px), 26px); min-width: 2px; border-radius: 4px 4px 0 0; background: var(--series); transition: height var(--time-soft) var(--ease-soft), background-color 120ms, opacity 120ms; }
.is-on i { background: var(--fuel-deep); }
.is-off i { opacity: 0.45; }
.bars-month span { position: absolute; bottom: 0; font-size: 0.8125rem; color: var(--ink-soft); white-space: nowrap; }
</style>
