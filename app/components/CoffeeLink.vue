<script setup lang="ts">
import { mdiCoffee } from '@mdi/js'
</script>

<template>
  <!-- Di tab baru, karena rute dan gambar di tab ini hilang kalau halamannya ditinggalkan. -->
  <a href="https://saweria.co/syehbiherbian" target="_blank" rel="noopener" lang="en" class="inline-flex items-center gap-2">
    <SvgIcon :path="mdiCoffee" /> Buy me some coffee
  </a>
</template>
