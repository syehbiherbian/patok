<script setup lang="ts">
import type { Mode } from '~/lib/types'
import { MODE_LABEL, MODES } from '~/lib/modes'

defineProps<{ mode: Mode }>()
defineEmits<{ choose: [mode: Mode] }>()
</script>

<template>
  <div role="group" aria-label="Mode perjalanan" class="grid grid-cols-4 border-2 border-ink">
    <button
      v-for="option in MODES"
      :key="option"
      type="button"
      class="flex min-h-16 flex-col items-center justify-center gap-0.5 border-ink text-sm font-semibold not-last:border-r-2"
      :class="option === mode ? 'bg-(--mode) shadow-[inset_0_-5px_0_0_var(--color-ink)]' : 'bg-white hover:bg-paper'"
      :aria-pressed="option === mode"
      @click="$emit('choose', option)"
    >
      <ModeIcon :mode="option" class="text-xl" />
      {{ MODE_LABEL[option] }}
    </button>
  </div>
</template>
