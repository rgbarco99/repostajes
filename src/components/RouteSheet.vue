<script setup lang="ts">
/* The question other apps ask before leaving: which maps? iOS has no such list to call, each
   app draws its own, and it does not say which ones are installed. The options are links and
   not buttons: from a web app on the home screen, only a pressed link opens the other app. */
import { nextTick, ref, shallowRef } from 'vue'
import { mapAppsFor, mMapNames, routeTo } from '../domain/routes'
import type { Point } from '../domain/stations'
import { reducedMotion, tick } from '../motion/spring'

const oDialog = ref<HTMLDialogElement>()
const oCards = ref<HTMLElement>()
const oGoal = shallowRef<(Point & { name: string; place: string }) | null>(null)
const { userAgent: sAgent } = navigator
const aApps = mapAppsFor(sAgent)
let bLeaving = false

const slide = (bOpening: boolean): Promise<unknown> => {
  if (reducedMotion() || document.hidden || !oDialog.value || !oCards.value) return Promise.resolve()
  const oOptions = { duration: bOpening ? 420 : 200, easing: bOpening ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'ease-in', fill: bOpening ? 'none' : 'forwards' } as const
  const aShade: Keyframe[] = [{ backgroundColor: 'transparent' }, {}]
  const aRise: Keyframe[] = [{ transform: 'translateY(100%)' }, { transform: 'none' }]
  const oShade = oDialog.value.animate(bOpening ? aShade : [{}, { backgroundColor: 'transparent' }], oOptions)
  oCards.value.animate(bOpening ? aRise : aRise.reverse(), oOptions)
  // With the other app already in front animations stand still, but it has to be closed on the way back
  return Promise.race([oShade.finished.catch(() => undefined), new Promise((fnDone) => setTimeout(fnDone, oOptions.duration + 60))])
}
async function open(oTo: Point & { name: string; place: string }): Promise<void> {
  if (oDialog.value?.open) return
  oGoal.value = oTo
  await nextTick()
  oDialog.value?.showModal()
  document.documentElement.classList.add('is-locked')
  tick()
  void slide(true)
}
async function close(): Promise<void> {
  if (bLeaving || !oDialog.value?.open) return
  bLeaving = true
  await slide(false)
  oDialog.value?.close()
  for (const oElement of [oDialog.value, oCards.value]) oElement?.getAnimations().forEach((oAnimation) => oAnimation.cancel())
  document.documentElement.classList.remove('is-locked')
  bLeaving = false
}
/** The link has to be there while the phone follows it. */
const onChosen = (): void => void setTimeout(close, 350)

defineExpose({ open })
</script>

<template>
  <dialog ref="oDialog" class="route" aria-labelledby="route-title" @cancel.prevent="close" @click.self="close">
    <div ref="oCards" class="route-cards">
      <div v-if="oGoal" class="route-card">
        <p id="route-title">Cómo llegar a {{ oGoal.name }}<small>{{ oGoal.place }}</small></p>
        <a v-for="sApp in aApps" :key="sApp" :href="routeTo(sApp, oGoal, sAgent)" target="_blank" rel="noopener noreferrer" @click="onChosen">{{ mMapNames[sApp] }}</a>
      </div>
      <button type="button" class="route-card route-cancel" @click="close">Cancelar</button>
    </div>
  </dialog>
</template>

<style scoped>
.route { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; overflow: clip; background: var(--scrim); color: var(--ink); overscroll-behavior: contain; }
.route::backdrop { background: none; }
.route-cards { position: absolute; inset: auto 0 0; max-width: 460px; margin-inline: auto; display: grid; gap: 8px; padding: 0 10px calc(10px + env(safe-area-inset-bottom)); }
.route-card { border-radius: 18px; background: var(--paper); text-align: center; overflow: clip; }
.route-card p { padding: 14px 20px; font-size: 0.9375rem; font-weight: 600; line-height: 1.35; color: var(--ink-soft); }
.route-card small { display: block; font-size: 0.875rem; font-weight: 460; }
.route-card a, .route-cancel { display: grid; place-items: center; width: 100%; min-height: 58px; font-size: 1.1875rem; text-decoration: none; color: var(--focus); }
.route-card a { border-top: 1px solid var(--line); font-weight: 540; }
.route-cancel { font-weight: 680; }
.route-card a:active, .route-cancel:active { background: var(--hover); }
.route-card a:focus-visible, .route-cancel:focus-visible { outline-offset: -4px; }
</style>
