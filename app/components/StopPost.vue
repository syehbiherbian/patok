<script setup lang="ts">
defineProps<{ letter: string }>()
</script>

<template>
  <span class="patok w-8.5 shrink-0">
    <span class="patok-cap h-3" />
    <span class="patok-body pb-0.5 text-center text-base leading-tight">{{ letter }}</span>
  </span>
</template>
