<script setup lang="ts">
import bodyFont from '@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2?url'
import displayFont from '@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff2?url'
import { MODE_COLOR, NO_MODE_COLOR } from '~/lib/modes'

// Situs ini hanya punya satu halaman. Alamat lain tidak boleh membalas halaman awal, karena mesin
// pencari akan menganggapnya isi ganda.
if (useRequestURL().pathname !== '/') throw createError({ status: 404, statusText: 'Not Found' })

useSiteMeta()

const planner = usePlanner()
const board = useBoard(planner.mode)
const color = computed(() => planner.mode.value ? MODE_COLOR[planner.mode.value] : NO_MODE_COLOR)

useHead({ meta: [{ name: 'theme-color', content: color }] })

// Cukup dari server. Di browser alamat hurufnya ditulis lengkap, jadi tautannya akan terpasang dua kali.
if (import.meta.server) {
  useHead({
    link: [displayFont, bodyFont].map(href => ({ rel: 'preload', as: 'font', type: 'font/woff2', href, crossorigin: '' })),
  })
}

// Dipasang langsung, bukan lewat useHead, supaya sudah berganti saat animasi memotret halamannya.
watch(color, value => document.documentElement.style.setProperty('--mode', value))

/** Alamat halaman awal, papan gambar, dan rute. Dari sini tombol kembali dibedakan dari tombol maju. */
const ADDRESSES = ['', '#gambar', '#rute']
let address = 0
function moveTo(next: number) {
  address = next
  history.pushState(null, '', ADDRESSES[next])
}

const view = shallowRef<'start' | 'route'>('start')
const isAsking = shallowRef(false)

// Tiap link baru mengganti isi halaman, jadi mulai lagi dari atas dan dari judulnya. Begitu juga saat
// masuk ke papan gambar dan saat gambarnya jadi rute. Menandai titik dan mengedit rute tidak termasuk.
watch([planner.link, planner.phase, planner.question], ([link, phase, question], [previousLink, previousPhase]) => {
  if (link === previousLink && (link || phase === previousPhase)) {
    isAsking.value = question !== null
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
  // Dengan entri riwayat ini, tombol kembali di HP pulang ke halaman awal, bukan keluar dari situs. Rute
  // dari gambar punya entri sendiri, jadi tombol kembali di situ membuka gambarnya lagi.
  if (previousPhase === 'start') moveTo(phase === 'draw' ? 1 : 2)
  else if (previousPhase === 'draw' && phase === 'map') moveTo(2)

  // Petanya tidak berganti saat gambarnya jadi rute, jadi tidak perlu dianimasikan.
  const isSameMap = previousPhase !== 'start' && phase !== 'start' && !link && !previousLink
  if (document.startViewTransition && !isSameMap) document.startViewTransition(show)
  else void show()
})

function followHistory() {
  const next = ADDRESSES.indexOf(location.hash)
  const isBack = next < address
  address = next
  // Tombol maju dibiarkan, karena rute yang sudah ditinggalkan tidak disimpan.
  if (!isBack) return
  if (planner.drawing.value) planner.editDrawing()
  else planner.startOver()
}
onMounted(() => {
  if (location.hash === ADDRESSES[1]) planner.startDrawing()
  // Halaman yang baru dimuat selalu mulai dari awal, apa pun alamatnya.
  history.replaceState(null, '', location.pathname + location.search)
  window.addEventListener('popstate', followHistory)
})
onBeforeUnmount(() => window.removeEventListener('popstate', followHistory))
</script>

<template>
  <StartView v-if="view === 'start'" :planner />
  <RouteView v-else :planner :board />
  <ModeDialog v-if="isAsking" :planner />
</template>
