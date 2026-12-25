<script setup lang="ts">
/* Digits in cells of equal width, so columns of figures line up. The tabular digits the
   typeface brings have a slashed zero that looks like code. */
defineProps<{ value: string }>()
</script>

<template>
  <span class="sr-only">{{ value }}</span><span class="fixed" aria-hidden="true"><template v-for="(sChar, iIndex) in [...value]" :key="iIndex"><i v-if="/\d/.test(sChar)">{{ sChar }}</i><template v-else>{{ sChar }}</template></template></span>
</template>

<style scoped>
.fixed { user-select: none; -webkit-user-select: none; }
.fixed i { display: inline-block; width: 1ch; text-align: center; font-style: normal; }
</style>
