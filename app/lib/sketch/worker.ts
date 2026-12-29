import type { Ask, SnapAnswer, SpotsAnswer } from './client'
import { createSketcher } from './sketcher'
import { createTileStore } from './tiles'

// Pencocokan gambar berjalan di sini supaya tarikan jari di halaman tetap mulus.

const { snap, findSpots } = createSketcher(createTileStore())
/** Pencarian posisi berhenti begitu ada pesan yang lebih baru. */
let latest = 0

self.onmessage = async ({ data }: MessageEvent<Ask & { id: number }>) => {
  const run = ++latest
  // Kalau ada galat yang tidak terduga, halamannya tetap dijawab supaya tidak menunggu selamanya.
  let answer: SnapAnswer | SpotsAnswer = { ok: false, reason: 'no-roads' }
  try {
    answer = data.type === 'snap'
      ? await snap(data.ask)
      : await findSpots(data.ask, () => run !== latest, better => self.postMessage({ id: data.id, better }))
  }
  finally {
    self.postMessage({ id: data.id, answer })
  }
}
