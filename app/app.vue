<script setup lang="ts">
import displayFont from '@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff2?url'
import { MODE_COLOR, NO_MODE_COLOR } from '~/lib/modes'

const planner = usePlanner()
const color = computed(() => planner.mode.value ? MODE_COLOR[planner.mode.value] : NO_MODE_COLOR)

useHead({
  meta: [{ name: 'theme-color', content: color }],
  link: [{ rel: 'preload', as: 'font', type: 'font/woff2', href: displayFont, crossorigin: '' }],
})

// Dipasang langsung, bukan lewat useHead, supaya sudah berganti saat animasi memotret halamannya.
watch(color, value => document.documentElement.style.setProperty('--mode', value))

const view = shallowRef<'start' | 'route'>('start')
const isAsking = shallowRef(false)

// Tiap link baru mengganti isi halaman, jadi mulai lagi dari atas dan dari judulnya. Menandai titik
// dan mengedit rute memakai halaman yang sama, supaya petanya tidak dimuat ulang.
watch([planner.link, planner.linkWithoutMode], ([link, linkWithoutMode], [previous]) => {
  if (link === previous) {
    isAsking.value = linkWithoutMode !== null
    return
  }
  const show = async () => {
    view.value = planner.phase.value === 'start' ? 'start' : 'route'
    // Modalnya hilang bersama halaman lama, supaya halaman di belakangnya tidak sempat berkedip.
    isAsking.value = false
    await nextTick()
    window.scrollTo(0, 0)
    document.querySelector<HTMLElement>('[data-view-heading]')?.focus({ preventScroll: true })
  }
  // Satu entri riwayat, supaya tombol kembali di HP pulang ke halaman awal, bukan keluar dari situs.
  if (!previous) history.pushState(null, '')

  if (document.startViewTransition) document.startViewTransition(show)
  else void show()
})

onMounted(() => window.addEventListener('popstate', planner.startOver))
onBeforeUnmount(() => window.removeEventListener('popstate', planner.startOver))
</script>

<template>
  <StartView v-if="view === 'start'" :planner />
  <RouteView v-else :planner />
  <ModeDialog v-if="isAsking" :planner />
</template>
