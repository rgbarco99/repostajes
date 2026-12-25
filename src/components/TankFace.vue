<script setup lang="ts">
/* What is written on the tank. It is drawn twice, once per colour: see TankHero. */
import { computed } from 'vue'
import { formatDay, formatNumber } from '../domain/format'
import type { TankEstimate } from '../domain/stats'
import type { Refuel } from '../domain/types'
import RollNumber from './RollNumber.vue'

const oProps = defineProps<{ tank: TankEstimate | null; last: Refuel | null; tankLiters: number; carName: string; crowded?: boolean }>()

const oHeadline = computed(() => {
  const { tank: oTank, last: oLast } = oProps
  if (oTank?.rangeKm) return { value: formatNumber(Math.round(oTank.rangeKm / 5) * 5), unit: 'km', text: 'te quedan en el depósito, más o menos' }
  if (oTank) return { value: formatNumber(oTank.liters), unit: 'L', text: 'te quedan en el depósito, más o menos' }
  if (oLast) return { value: formatNumber(oLast.liters, 2), unit: 'L', text: 'en el último repostaje' }
  return null
})
const aMarks = computed(() => [
  { at: 1, label: `${formatNumber(oProps.tankLiters)} L` }, { at: 0.75, label: '' }, { at: 0.5, label: '½' }, { at: 0.25, label: '' }, { at: 0, label: '0' },
])
</script>

<template>
  <div class="face">
    <p class="face-car" :class="{ 'is-crowded': crowded }">{{ carName }}</p>
    <ol class="face-gauge">
      <li v-for="oMark in aMarks" :key="oMark.at" :style="{ '--at': oMark.at }"><span>{{ oMark.label }}</span></li>
    </ol>
    <div v-if="oHeadline" class="face-main">
      <p class="face-figure wide"><RollNumber :value="oHeadline.value" /><small>{{ oHeadline.unit }}</small></p>
      <p class="face-text">{{ oHeadline.text }}</p>
    </div>
    <div v-if="last" class="face-last">
      <p>Último, {{ formatDay(last.date) }}</p>
      <dl>
        <div><dt class="sr-only">Total</dt><dd><RollNumber :value="formatNumber(last.total, 2)" /> €</dd></div>
        <div><dt class="sr-only">Litros</dt><dd><RollNumber :value="formatNumber(last.liters, 2)" /> L</dd></div>
        <div><dt class="sr-only">Precio</dt><dd><RollNumber :value="formatNumber(last.price, 3)" /> €/L</dd></div>
      </dl>
    </div>
  </div>
</template>

<style scoped>
.face { position: absolute; inset: 0; padding: var(--edge); display: flex; flex-direction: column; justify-content: flex-end; }
.face-car { position: absolute; left: var(--edge); top: calc(env(safe-area-inset-top) + 18px); font-size: 1.125rem; font-weight: 640; font-stretch: 112%; max-width: calc(100% - 90px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.face-car.is-crowded { max-width: calc(100% - 180px); }
.face-gauge { position: absolute; right: 0; top: var(--full-at); bottom: var(--empty-at); margin: 0; padding: 0; list-style: none; font-size: 0.8125rem; font-weight: 560; }
.face-gauge li { position: absolute; right: 0; bottom: calc(var(--at) * 100%); display: flex; align-items: center; gap: 8px; transform: translateY(50%); white-space: nowrap; }
.face-gauge li::after { content: ''; width: 12px; height: 2px; background: currentColor; }
.face-gauge li:nth-child(odd)::after { width: 22px; }
.face-main { margin-bottom: auto; padding-top: calc(var(--full-at) + 14px); }
.face-figure { font-size: clamp(4.6rem, 21vw, 6.4rem); line-height: 1; font-weight: 700; letter-spacing: -0.03em; margin-left: -0.05em; }
.face-figure small { font-size: 0.32em; letter-spacing: -0.01em; margin-left: 0.25em; }
.face-text { max-width: 21ch; text-wrap: balance; font-size: 1.0625rem; line-height: 1.3; font-weight: 520; }
.face-last { font-weight: 520; }
.face-last dl { display: flex; flex-wrap: wrap; gap: 0 20px; font-size: 1.1875rem; font-weight: 640; font-stretch: 112%; }
@media (min-width: 1000px) {
  .face { padding: 32px; }
  .face-car { left: 32px; top: 28px; }
  .face-figure { font-size: clamp(6rem, 9.6vw, 9rem); }
  .face-text { font-size: 1.25rem; }
}
</style>
