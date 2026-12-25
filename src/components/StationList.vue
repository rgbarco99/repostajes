<script setup lang="ts">
/* The rows of a search, the same under the field of a computer and on the whole screen of a
   phone. For petrol stations and for towns. */
import { computed, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import type { StationRow } from './StationField.vue'

const oProps = defineProps<{ name?: string; id: string; rows: StationRow[]; active: number; caption: string; source: string; canLocate: boolean; locating: boolean; freeText?: string; freeFirst?: boolean }>()
const oEmit = defineEmits<{ choose: [sLabel: string]; locate: []; scrolled: [] }>()

const oListComponent = ref<{ $el: HTMLElement }>()
const oList = computed(() => oListComponent.value?.$el)

watch(() => oProps.rows, () => oList.value?.scrollTo({ top: 0 }))
watch(() => oProps.active, () => oList.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }), { flush: 'post' })

const onScroll = (): void => {
  if (oProps.active < 0 && (oList.value?.scrollTop ?? 0) > 12) oEmit('scrolled')
}
</script>

<template>
  <div class="rows">
    <div class="rows-top">
      <span class="hint" role="status">{{ caption }}</span>
      <button v-if="canLocate" type="button" @pointerdown.prevent @click="oEmit('locate')"><AppIcon name="pin" :size="18" />{{ locating ? 'Buscándote…' : 'Cerca de mí' }}</button>
    </div>
    <TransitionGroup :id="`${id}-list`" ref="oListComponent" tag="ul" name="glide" role="listbox" :aria-label="name ?? 'Gasolineras'" class="rows-list" @scroll.passive="onScroll">
      <li
        v-for="(oRow, iIndex) in rows" :id="`${id}-${iIndex}`" :key="oRow.label" role="option" :aria-selected="iIndex === active"
        @pointerdown.prevent @click="oEmit('choose', oRow.label)"
      >
        <b>{{ oRow.brand }}<small v-if="oRow.used"> ya has ido</small></b><span class="rows-distance">{{ oRow.distance }}</span>
        <span v-if="oRow.place" class="rows-place">{{ oRow.place }}</span>
      </li>
      <li v-if="freeText" key="free-text" class="rows-free" :class="{ 'is-first': freeFirst }" role="option" :aria-selected="false" @pointerdown.prevent @click="oEmit('choose', freeText)">
        <b>Usar “{{ freeText }}”</b><span class="rows-place">Tal como lo has escrito</span>
      </li>
    </TransitionGroup>
    <p v-if="source" class="rows-source">{{ source }}</p>
  </div>
</template>

<style scoped>
.rows { display: flex; flex-direction: column; min-height: 0; }
.rows-top { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 46px; padding: 4px var(--rows-edge, 14px); border-bottom: 1px solid var(--line); }
.rows-top button { flex: none; display: inline-flex; align-items: center; gap: 6px; min-height: 38px; font-size: 0.9375rem; font-weight: 640; color: var(--focus); }
.rows-list { position: relative; display: flex; flex-direction: column; flex: 1; min-height: 0; list-style: none; margin: 0; padding: 0; overflow-y: auto; overscroll-behavior: contain; }
.rows-list li { flex: none; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 12px; padding: 9px var(--rows-edge, 14px); cursor: pointer; background: var(--paper); }
.rows-list li + li { border-top: 1px solid var(--line); }
.rows-list li[aria-selected='true'], .rows-list li:active { background: var(--hover); }
.rows-list b { font-weight: 620; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rows-list small { font-weight: 480; color: var(--cheap); }
.rows-list .rows-free b { grid-column: 1 / -1; color: var(--focus); }
/* When nothing matches in full, what was typed goes before the loose matches */
.rows-list .rows-free.is-first { order: -1; border-top: 0; border-bottom: 1px solid var(--line); }
.rows-place { grid-column: 1 / -1; font-size: 0.875rem; line-height: 1.35; color: var(--ink-soft); }
.rows-distance { font-size: 0.9375rem; font-weight: 560; }
.rows-source { flex: none; padding: 6px var(--rows-edge, 14px) 7px; border-top: 1px solid var(--line); font-size: 0.75rem; color: var(--ink-soft); }
/* While typing, the ones that stay slide to their new place */
.glide-move { transition: transform 260ms var(--ease-soft); }
.glide-enter-active { transition: opacity 160ms; }
.glide-enter-from { opacity: 0; }
@media (hover: hover) and (pointer: fine) { .rows-list li:hover { background: var(--hover); } }
</style>
