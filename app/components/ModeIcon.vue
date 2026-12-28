<script setup lang="ts">
import type { Mode } from '~/lib/types'
import { mdiBike, mdiCar, mdiMotorbike, mdiWalk } from '@mdi/js'

defineProps<{ mode: Mode }>()

const PATHS: Record<Mode, string> = { jalan: mdiWalk, sepeda: mdiBike, motor: mdiMotorbike, mobil: mdiCar }
</script>

<template>
  <SvgIcon :path="PATHS[mode]" />
</template>
