<script setup lang="ts">
import type { Shape } from '~/lib/sketch/shapes'
import { SHAPES } from '~/lib/sketch/shapes'

defineEmits<{ pick: [shape: Shape], close: [] }>()
</script>

<template>
  <ModalDialog title="Pilih bentuk" @close="$emit('close')">
    <div class="grid grid-cols-3 gap-0.5 border-t-2 border-ink bg-ink sm:grid-cols-4">
      <button
        v-for="shape in SHAPES"
        :key="shape.name"
        type="button"
        class="flex flex-col items-center gap-1 bg-white px-2 pt-3 pb-2 text-sm font-semibold hover:bg-(--mode) focus-visible:-outline-offset-5 active:bg-(--mode)"
        @click="$emit('pick', shape)"
      >
        <svg viewBox="-5 -5 110 110" class="size-13" fill="none" stroke="currentColor" stroke-width="7" stroke-linejoin="round" aria-hidden="true"><path :d="shape.path" /></svg>
        {{ shape.name }}
      </button>
    </div>
  </ModalDialog>
</template>
