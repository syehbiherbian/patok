<script setup lang="ts">
defineProps<{ compact?: boolean }>()
</script>

<template>
  <!-- Link biasa, supaya selalu kembali ke halaman awal yang bersih. -->
  <a href="/" class="inline-flex min-h-11 items-center gap-2 font-display text-xl no-underline">
    <span class="patok w-5.5" aria-hidden="true"><span class="patok-cap h-3 bg-white" /><span class="patok-body h-4.5" /></span>
    <span :class="{ 'sr-only lg:not-sr-only': compact }">Patok</span>
  </a>
</template>
