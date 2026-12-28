/** Warna tetap untuk tiap tipe jalan dan permukaan, supaya artinya sama di semua rute. */
export const ROAD_COLOR: Record<string, string> = {
  'Tol atau bebas hambatan': '#F0524B',
  'Jalan utama': '#FFD84D',
  'Jalan penghubung': '#FF9C6E',
  'Jalan kecil': '#B9A5F5',
  'Jalan setapak': '#B5763A',
  'Jalan kebun atau hutan': '#2E9E6B',
  'Jalur pejalan kaki': '#A3EB87',
  'Jalur sepeda': '#86D2F9',
  'Feri': '#3F6FE0',

  'Aspal, beton, atau paving': '#8D929C',
  'Batu tata': '#B9A5F5',
  'Kerikil padat': '#FFD84D',
  'Kerikil': '#FF9C6E',
  'Tanah atau alami': '#B5763A',

  'Lainnya': '#D9D3C3',
}

/** Kelas kemiringan, dari turunan sampai tanjakan paling curam. `from` dalam persen. */
export const SLOPES = [
  { from: -Infinity, label: 'Turun', color: '#86D2F9' },
  { from: -3, label: 'Landai', color: '#A3EB87' },
  { from: 3, label: 'Naik 3–6%', color: '#FFD84D' },
  { from: 6, label: '6–10%', color: '#FF9C6E' },
  { from: 10, label: 'Di atas 10%', color: '#F0524B' },
] as const

export const slopeClass = (percent: number) => SLOPES.findLast(({ from }) => percent >= from)!
