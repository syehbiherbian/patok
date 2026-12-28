import type { Mode } from './types'

export const MODES: readonly Mode[] = ['jalan', 'sepeda', 'motor', 'mobil']

export const MODE_LABEL: Record<Mode, string> = {
  jalan: 'Jalan kaki',
  sepeda: 'Sepeda',
  motor: 'Motor',
  mobil: 'Mobil',
}

/** Warna bilah atas, tombol utama, dan garis rute. Kontrasnya dengan teks hitam minimal 9:1. */
export const MODE_COLOR: Record<Mode, string> = {
  jalan: '#A3EB87',
  sepeda: '#86D2F9',
  motor: '#FF9C6E',
  mobil: '#F9A9DC',
}

/** Dipakai selama modenya belum pasti. Nilainya sama dengan `--color-sun` di main.css. */
export const NO_MODE_COLOR = '#FFD84D'
