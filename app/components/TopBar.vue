<script setup lang="ts">
import type { Planner } from '~/lib/planner'

defineProps<{ planner: Planner }>()
</script>

<template>
  <header class="flex items-start gap-3 border-b-2 border-ink bg-(--mode) px-4 py-2.5 transition-colors duration-300 lg:gap-6 lg:px-6">
    <SiteMark compact />
    <LinkForm :planner compact class="min-w-0 flex-1 lg:max-w-3xl" />
  </header>
</template>
