/** Jarak dengan ketelitian yang wajar dibaca: 5,63 km, 12,3 km, 163 km. */
export function formatKm(km: number): string {
  const maximumFractionDigits = km < 10 ? 2 : km < 100 ? 1 : 0
  return km.toLocaleString('id-ID', { maximumFractionDigits })
}

/** Data ketinggian di kota ikut menghitung bangunan, jadi angka yang lebih rinci akan menyesatkan. */
export function formatClimb(meters: number): string {
  return meters.toLocaleString('id-ID', { maximumSignificantDigits: 2 })
}
