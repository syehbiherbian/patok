<script setup lang="ts">
defineProps<{ path: string }>()
</script>

<template>
  <svg viewBox="0 0 24 24" class="size-[1.2em] shrink-0" fill="currentColor" aria-hidden="true">
    <path :d="path" />
  </svg>
</template>
