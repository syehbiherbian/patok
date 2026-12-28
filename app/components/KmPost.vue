<script setup lang="ts">
import { formatKm } from '~/lib/format'

/** Patok kilometer berisi jarak rute. Jarak lama tidak ditampilkan selama rute baru dihitung. */
defineProps<{ km: number | null, isRouting: boolean }>()
</script>

<template>
  <p class="patok w-32 shrink-0 text-center">
    <span class="patok-cap flex h-14 items-end justify-center pb-1.5 text-xl leading-none">km</span>
    <span class="patok-body flex h-18 items-center justify-center text-[2.5rem] leading-none tracking-tight">
      <span v-if="isRouting" aria-hidden="true" class="animate-pulse">...</span>
      <template v-else-if="km !== null">{{ formatKm(km) }}</template>
      <span v-else aria-hidden="true">?</span>
    </span>
  </p>
</template>
