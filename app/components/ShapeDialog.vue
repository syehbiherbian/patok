<script setup lang="ts">
import type { Shape } from '~/lib/sketch/shapes'
import { readKm } from '~/lib/sketch/distance'
import { SHAPES } from '~/lib/sketch/shapes'

defineEmits<{ pick: [shape: Shape], close: [] }>()
/** Jarak yang diketik user. Kosong berarti gambarnya sebesar layar. */
const distance = defineModel<string>('distance', { required: true })
const isReady = computed(() => distance.value.trim() === '' || readKm(distance.value) !== null)
/** Papan ketiknya ditutup dulu, supaya bentuk-bentuknya terlihat. */
const closeKeyboard = () => (document.activeElement as HTMLElement).blur()
</script>

<template>
  <ModalDialog title="Pilih bentuk" @close="$emit('close')">
    <form class="px-5 pb-5" @submit.prevent="closeKeyboard">
      <DistanceField v-model="distance" hint="Kosongkan kalau mau sebesar layar." />
    </form>
    <div class="grid grid-cols-4 gap-0.5 border-t-2 border-ink bg-ink max-[21.5rem]:grid-cols-3">
      <button
        v-for="shape in SHAPES"
        :key="shape.name"
        type="button"
        class="flex flex-col items-center gap-1 bg-white px-1 pt-3 pb-2 text-sm font-semibold focus-visible:-outline-offset-5 enabled:hover:bg-(--mode) enabled:active:bg-(--mode) disabled:text-ink/35"
        :disabled="!isReady"
        @click="$emit('pick', shape)"
      >
        <svg viewBox="-5 -5 110 110" class="size-13" fill="none" stroke="currentColor" stroke-width="7" stroke-linejoin="round" aria-hidden="true"><path :d="shape.path" /></svg>
        {{ shape.name }}
      </button>
    </div>
  </ModalDialog>
</template>
