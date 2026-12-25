<script setup lang="ts">
/* Photos being read. Nothing is uploaded or kept: they live here until the form closes. */
import { ref } from 'vue'
import AppIcon from './AppIcon.vue'
import type { Box } from '../domain/deduce'

/** A photo taken from here is of this moment and this place; one from the library may not be. */
export type PhotoSource = 'camera' | 'library'

export interface PhotoItem {
  id: number
  url: string
  state: 'reading' | 'done' | 'failed'
  width: number
  height: number
  boxes: Box[] // every piece of text found
  hits: Box[] // the ones that ended up in the form
  message: string
}

const oProps = defineProps<{ photos: PhotoItem[] }>()
const oEmit = defineEmits<{ files: [aFiles: File[], sSource: PhotoSource]; remove: [iId: number] }>()


const bChoosing = ref(false)
const bDropping = ref(false)
const oCamera = ref<HTMLInputElement>()
const oGallery = ref<HTMLInputElement>()
const mFigures = new Map<number, SVGSVGElement>()

const onPick = (oEvent: Event, sSource: PhotoSource): void => {
  const oInput = oEvent.target as HTMLInputElement
  const aFiles = [...(oInput.files ?? [])]
  oInput.value = '' // the same photo can be chosen again
  bChoosing.value = false
  if (aFiles.length) oEmit('files', aFiles, sSource)
}
const onDrop = (oEvent: DragEvent): void => {
  bDropping.value = false
  const aFiles = [...(oEvent.dataTransfer?.files ?? [])].filter((oFile) => oFile.type.startsWith('image/'))
  if (aFiles.length) oEmit('files', aFiles, 'library')
}
const setFigure = (iId: number, vElement: unknown): void => {
  if (vElement) mFigures.set(iId, vElement as SVGSVGElement)
  else mFigures.delete(iId)
}

/** Where a box of the photo is on screen right now. */
const boxOnScreen = (iId: number, oBox: Box): DOMRect | null => {
  const oSvg = mFigures.get(iId)
  const oPhoto = oProps.photos.find((oItem) => oItem.id === iId)
  if (!oSvg || !oPhoto?.width) return null
  const oRect = oSvg.getBoundingClientRect()
  const fScale = Math.max(oRect.width / oPhoto.width, oRect.height / oPhoto.height)
  const fLeft = oRect.left + (oRect.width - oPhoto.width * fScale) / 2
  const fTop = oRect.top + (oRect.height - oPhoto.height * fScale) / 2
  return new DOMRect(fLeft + (oBox.cx - oBox.w / 2) * fScale, fTop + (oBox.cy - oBox.h / 2) * fScale, oBox.w * fScale, oBox.h * fScale)
}
defineExpose({ boxOnScreen })
</script>

<template>
  <div class="strip" :class="{ 'is-dropping': bDropping }" @dragover.prevent="bDropping = true" @dragleave="bDropping = false" @drop.prevent="onDrop">
    <figure v-for="oPhoto in oProps.photos" :key="oPhoto.id" class="shot" :class="`is-${oPhoto.state}`">
      <img :src="oPhoto.url" alt="Foto para leer" />
      <svg v-if="oPhoto.width" :ref="(vElement) => setFigure(oPhoto.id, vElement)" :viewBox="`0 0 ${oPhoto.width} ${oPhoto.height}`" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <mask :id="`holes-${oPhoto.id}`">
            <rect :width="oPhoto.width" :height="oPhoto.height" fill="#fff" />
            <rect v-for="(oBox, iIndex) in oPhoto.hits" :key="iIndex" :x="oBox.cx - oBox.w / 2" :y="oBox.cy - oBox.h / 2" :width="oBox.w" :height="oBox.h" :rx="oBox.h * 0.16" :transform="`rotate(${oBox.angle} ${oBox.cx} ${oBox.cy})`" fill="#000" />
          </mask>
        </defs>
        <rect class="shot-dim" :width="oPhoto.width" :height="oPhoto.height" :mask="`url(#holes-${oPhoto.id})`" />
        <rect
          v-for="(oBox, iIndex) in oPhoto.state === 'reading' ? oPhoto.boxes : oPhoto.hits" :key="iIndex" class="shot-box"
          :x="oBox.cx - oBox.w / 2" :y="oBox.cy - oBox.h / 2" :width="oBox.w" :height="oBox.h" :rx="oBox.h * 0.16"
          :transform="`rotate(${oBox.angle} ${oBox.cx} ${oBox.cy})`" :style="{ animationDelay: `${iIndex * 28}ms` }"
        />
      </svg>
      <span v-if="oPhoto.state === 'reading'" class="shot-beam"></span>
      <figcaption>{{ oPhoto.message }}</figcaption>
      <button type="button" class="shot-remove press" aria-label="Quitar esta foto" @click="oEmit('remove', oPhoto.id)"><AppIcon name="close" :size="18" /></button>
    </figure>

    <div class="adder" :class="{ 'is-open': bChoosing, 'is-small': oProps.photos.length > 0 }">
      <button type="button" class="adder-plus" :aria-expanded="bChoosing" aria-label="Añadir foto del surtidor o del cuentakilómetros" @click="bChoosing = !bChoosing">
        <AppIcon name="plus" :size="30" />
        <span v-if="!oProps.photos.length">Foto del surtidor, del cuentakilómetros o de los dos</span>
      </button>
      <button type="button" class="adder-choice" :tabindex="bChoosing ? 0 : -1" :aria-hidden="!bChoosing" @click="oCamera?.click()"><AppIcon name="camera" :size="26" /><span>Hacer foto</span></button>
      <button type="button" class="adder-choice" :tabindex="bChoosing ? 0 : -1" :aria-hidden="!bChoosing" @click="oGallery?.click()"><AppIcon name="images" :size="26" /><span>Elegir fotos</span></button>
    </div>
    <input ref="oCamera" type="file" accept="image/*" capture="environment" hidden @change="onPick($event, 'camera')" />
    <input ref="oGallery" type="file" accept="image/*" multiple hidden @change="onPick($event, 'library')" />
  </div>
</template>

<style scoped>
.strip { display: flex; gap: 10px; height: 196px; margin-inline: calc(var(--edge) * -1); padding-inline: var(--edge); overflow-x: auto; scroll-snap-type: x proximity; scroll-padding: var(--edge); scrollbar-width: none; }
.strip:not(:has(.shot)) { height: 104px; overflow: visible; }
.shot { position: relative; flex: 0 0 134px; overflow: hidden; border-radius: 14px; background: var(--field); scroll-snap-align: start; }
.shot img, .shot svg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.shot-dim { fill: rgb(6 30 38 / 0.62); opacity: 0; transition: opacity 400ms; }
.is-done .shot-dim { opacity: 1; }
.shot-box { fill: none; stroke: var(--fuel); stroke-width: 2.5px; vector-effect: non-scaling-stroke; animation: box-in 260ms var(--ease-soft) backwards; }
.is-reading .shot-box { stroke-width: 1.5px; opacity: 0.85; }
@keyframes box-in { from { opacity: 0; stroke-width: 9px; } }
.shot-beam { position: absolute; inset: 0; background: linear-gradient(#0000, color-mix(in srgb, var(--fuel) 55%, transparent)) 0 0 / 100% 46px no-repeat; border-bottom: 0; animation: beam 1.5s cubic-bezier(.5, 0, .5, 1) infinite alternate; }
@keyframes beam { from { transform: translateY(-46px); } to { transform: translateY(calc(100% - 46px)); } }
.shot figcaption { position: absolute; inset: auto 0 0; padding: 22px 10px 8px; font-size: 0.8125rem; line-height: 1.25; font-weight: 560; color: #fff; background: linear-gradient(#0000, rgb(6 30 38 / 0.85)); }
.shot-remove { position: absolute; top: 6px; right: 6px; width: 32px; height: 32px; display: grid; place-items: center; border-radius: 50%; background: rgb(6 30 38 / 0.7); color: #fff; }
.shot-remove::after { content: ''; position: absolute; inset: -6px; }

/* The plus splits in two: the camera or the photo library */
.adder { position: relative; flex: 1 0 auto; display: grid; grid-template-columns: 1fr 1fr; gap: 0; min-width: 100%; }
.adder.is-small { min-width: 62px; flex: 0 0 62px; grid-template-columns: none; grid-template-rows: 1fr 1fr; }
.adder-choice { display: grid; place-content: center; justify-items: center; gap: 6px; font-size: 0.9375rem; font-weight: 580; background: color-mix(in srgb, var(--fuel) 24%, var(--paper)); transition: border-radius var(--time-snappy) var(--ease-snappy), transform var(--time-snappy) var(--ease-snappy); }
.adder-choice:nth-child(2) { border-radius: 16px 0 0 16px; }
.adder-choice:nth-child(3) { border-radius: 0 16px 16px 0; }
.is-small .adder-choice span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.is-small .adder-plus { padding: 0; }
.is-small .adder-choice:nth-child(2) { border-radius: 16px 16px 0 0; }
.is-small .adder-choice:nth-child(3) { border-radius: 0 0 16px 16px; }
.adder.is-open .adder-choice { border-radius: 16px; }
.adder.is-open:not(.is-small) .adder-choice:nth-child(2) { transform: translateX(-3px) scaleX(0.985); }
.adder.is-open:not(.is-small) .adder-choice:nth-child(3) { transform: translateX(3px) scaleX(0.985); }
.adder.is-small.is-open .adder-choice:nth-child(2) { transform: translateY(-2px) scaleY(0.97); }
.adder.is-small.is-open .adder-choice:nth-child(3) { transform: translateY(2px) scaleY(0.97); }
.adder-choice:active { background: var(--fuel); color: var(--fuel-ink); }
.adder-plus { position: absolute; inset: 0; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 14px; padding: 0 24px; border-radius: 16px; text-align: left; font-weight: 560; line-height: 1.3; background: color-mix(in srgb, var(--fuel) 24%, var(--paper)); transition: opacity 180ms, transform 240ms var(--ease-soft), visibility 0s; }
.adder-plus span { max-width: 24ch; }
.adder-plus svg { flex: none; transition: transform 300ms var(--ease-soft); }
.is-open .adder-plus { opacity: 0; visibility: hidden; transition: opacity 180ms, visibility 0s 180ms; }
.is-open .adder-plus svg { transform: rotate(90deg) scale(0.6); }
.is-dropping .adder-plus { box-shadow: inset 0 0 0 3px var(--fuel); }
</style>
