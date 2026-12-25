<script setup lang="ts">
/* The tank of the car with the fuel that should be left in it. The text exists twice, in
   light ink over the empty part and in dark ink over the fuel, and the second copy is cut
   along the surface on every frame: letters change colour exactly where the wave passes. */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { TankEstimate } from '../domain/stats'
import type { Refuel } from '../domain/types'
import { Liquid } from '../motion/liquid'
import TankFace from './TankFace.vue'

const oProps = defineProps<{ tank: TankEstimate | null; last: Refuel | null; tankLiters: number; carName: string; crowded?: boolean }>()
const oHero = ref<HTMLElement>()
const oCanvas = ref<HTMLCanvasElement>()
const oWet = ref<HTMLElement>()
let oLiquid: Liquid | null = null

const level = (): number => oProps.tank?.ratio ?? (oProps.last ? oProps.last.liters / oProps.tankLiters : 0.12)

/* The page moves, the fuel stays behind for a moment */
let fLastScroll = 0
const onScroll = (): void => {
  const fMoved = window.scrollY - fLastScroll
  fLastScroll = window.scrollY
  if (window.scrollY < window.innerHeight) oLiquid?.slosh(fMoved * 0.012)
}
let oLastPoint: { x: number; y: number } | null = null
const onMove = (oEvent: PointerEvent): void => {
  const oRect = oHero.value!.getBoundingClientRect()
  const oPoint = { x: (oEvent.clientX - oRect.left) / oRect.width, y: oEvent.clientY - oRect.top }
  if (oLastPoint && oEvent.pointerType === 'mouse') {
    const fSpeedX = (oPoint.x - oLastPoint.x) * oRect.width
    oLiquid?.push(oPoint.x, (oPoint.y - oLastPoint.y) * 0.035 - Math.abs(fSpeedX) * 0.008, 3)
  }
  oLastPoint = oPoint
}
const onTap = (oEvent: PointerEvent): void => {
  const oRect = oHero.value!.getBoundingClientRect()
  oLiquid?.push((oEvent.clientX - oRect.left) / oRect.width, 7, 3)
}
const oTheme = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
const redraw = (): void => oLiquid?.draw()

onMounted(() => {
  oLiquid = new Liquid({
    canvas: oCanvas.value!,
    wetLayer: oWet.value!,
    insets: () => {
      const oStyle = getComputedStyle(oHero.value!)
      return { top: parseFloat(oStyle.getPropertyValue('--full-at')), bottom: parseFloat(oStyle.getPropertyValue('--empty-at')) }
    },
  })
  oLiquid.setLevel(level())
  fLastScroll = window.scrollY
  window.addEventListener('scroll', onScroll, { passive: true })
  oTheme?.addEventListener('change', redraw)
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  oTheme?.removeEventListener('change', redraw)
  oLiquid?.destroy()
})
watch(() => [oProps.tank?.ratio, oProps.last?.id, oProps.tankLiters], () => oLiquid?.setLevel(level()))
defineExpose({ pour: () => oLiquid?.pour(), redraw })
</script>

<template>
  <section ref="oHero" class="tank" aria-label="Depósito" @pointermove="onMove" @pointerdown="onTap" @pointerleave="oLastPoint = null">
    <canvas ref="oCanvas" class="tank-fuel" aria-hidden="true"></canvas>
    <TankFace v-bind="oProps" class="tank-dry" />
    <div ref="oWet" class="tank-wet" aria-hidden="true" inert><TankFace v-bind="oProps" /></div>
    <slot />
  </section>
</template>

<style scoped>
.tank {
  --full-at: 76px; --empty-at: 26px;
  position: relative; overflow: hidden; background: var(--field); color: var(--field-ink);
  height: min(50svh, 430px); min-height: 350px;
}
.tank-fuel { position: absolute; inset: 0; width: 100%; height: 100%; }
.tank-wet { position: absolute; inset: 0; color: var(--fuel-ink); pointer-events: none; clip-path: inset(100% 0 0); }
@media (min-width: 1000px) {
  .tank { --full-at: 104px; --empty-at: 40px; position: sticky; top: 0; height: 100vh; height: 100dvh; }
}
</style>
