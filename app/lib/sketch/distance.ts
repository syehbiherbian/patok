import type { Spot } from './client'
import type { Drawing, Placement } from './drawing'
import type { Snap } from './snap'
import { boxOf, centerOf, NO_MOVE, strokesLength, transform } from './drawing'
import { metersPerUnit, TILE_ZOOM } from './plane'
import { RECOGNIZABLE } from './snap'

/** Jarak yang bisa diminta. Server rute menolak garis yang lebih panjang dari 200 km. */
export const MAX_KM = 200
export const MIN_KM = 1
/**
 * Rute yang sedikit lebih panjang masih diterima. Titik yang dikirim ke server berjarak 250 m, jadi
 * belokan di antaranya tidak ikut terukur. Di 14 rute yang dicoba, selisihnya 3 sampai 10 persen.
 */
export const LONGEST_KM = 204

/** Jarak yang diketik user, misalnya "200" atau "42,195". null kalau bukan angka di antara batasnya. */
export function readKm(text: string): number | null {
  const [, digits] = /^\s*(\d{1,3}(?:[.,]\d{1,3})?)\s*(?:km)?\s*$/i.exec(text) ?? []
  // Seribu biasa ditulis "1.000".
  if (!digits || digits.endsWith('.000')) return null
  const km = Number(digits.replace(',', '.'))
  return km >= MIN_KM && km <= MAX_KM ? km : null
}

/** Rute mengikuti belokan jalan, jadi biasanya lebih panjang dari gambarnya sebanyak ini. */
const ROUTE_PER_LINE = 1.4

const estimateKm = ({ strokes }: Drawing) => strokesLength(strokes) * metersPerUnit(strokes[0]![0]!.y) / 1000 * ROUTE_PER_LINE

/**
 * Gambar yang sama dengan ukuran yang kira-kira menghasilkan rute sepanjang ini. Ukuran tepatnya baru
 * ketahuan setelah dicocokkan dengan jalan. `currentKm` diisi kalau panjang rutenya sekarang diketahui.
 */
export function sizeFor(drawing: Drawing, km: number, currentKm = estimateKm(drawing)): Drawing {
  const pivot = drawing.start ? drawing.strokes[0]![0]! : centerOf(boxOf(drawing.strokes))
  return { ...transform(drawing, { ...NO_MOVE, pivot, scale: km / currentKm }), km }
}

/** Di peta yang jauh, gambar sebesar layar bisa jadi terlalu panjang untuk server rute, jadi dibatasi. */
export const withinReach = (drawing: Drawing) => estimateKm(drawing) > MAX_KM ? sizeFor(drawing, MAX_KM) : drawing

/**
 * Zoom petak yang masih cukup rinci untuk rute sampai sepanjang ini. Satu zoom lebih kasar berarti
 * petaknya empat kali lebih luas, jadi unduhannya jauh lebih kecil dan pencocokannya jauh lebih cepat.
 */
const DETAILS = [{ km: 30, zoom: TILE_ZOOM }, { km: 75, zoom: 13 }]
const COARSEST_ZOOM = 12

/** Selama jaraknya sudah diminta, zoomnya tidak ikut berganti dengan ukuran gambarnya. */
export function zoomFor(drawing: Drawing) {
  const routeKm = drawing.km ?? estimateKm(drawing)
  return DETAILS.find(({ km }) => routeKm <= km)?.zoom ?? COARSEST_ZOOM
}

/** Selisih yang masih dianggap sesuai dengan jarak yang diminta. */
const NEAR = 0.03
/** Lebih dari ini bukan lagi jarak yang diminta, jadi posisinya tidak ditawarkan. */
const TOO_FAR_OFF = 0.05
const TRIES = 5
/** Kemiripan di posisi yang sama masih bisa berubah sebanyak ini setelah ukurannya dipaskan. */
const GROWTH = 0.1

const offBy = ({ lengthM }: Snap, km?: number) => km ? Math.abs(lengthM / 1000 / km - 1) : 0
export const isTooLong = ({ lengthM }: Snap) => lengthM > LONGEST_KM * 1000

/** Rutenya bisa dihitung server, dan panjangnya masih bisa disebut sesuai dengan yang diminta. */
export const isNear = (snap: Snap, km?: number) => !isTooLong(snap) && offBy(snap, km) <= TOO_FAR_OFF

/** Kemiripannya, dikurangi kalau jaraknya meleset dari yang diminta. Meleset 10% setara dengan 21 poin. */
export function scoreOf(snap: Snap, km?: number) {
  return snap.similarity - Math.max(0, offBy(snap, km) - NEAR) * 3 - (isTooLong(snap) ? 1 : 0)
}

/**
 * Membesarkan atau mengecilkan gambarnya di satu posisi sampai rutenya sepanjang yang diminta. Panjang
 * rute tidak persis sebanding dengan ukurannya, karena jalan yang dipilih ikut berganti. Berhenti lebih
 * awal kalau posisinya tidak mungkin lagi mengalahkan kemiripan `toBeat`. `known` diisi kalau rute untuk
 * ukuran yang sekarang sudah ada. null kalau tidak ada jalan.
 */
export async function fitLength(here: Placement, km: number, match: (place: Placement) => Promise<Snap | null>, toBeat = 0, known: Snap | null = null): Promise<Spot | null> {
  const least = km * (1 - NEAR)
  const most = Math.min(km * (1 + NEAR), LONGEST_KM)
  const aim = (least + most) / 2
  let best: Spot | null = null
  let shorter: { by: number, km: number } | null = null
  let longer: { by: number, km: number } | null = null
  /** Ukuran terakhir yang rutenya masih berbentuk. */
  let shaped: number | null = null
  let by = 1
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const sized = resize(here, by)
    const snap = attempt === 1 && known ? known : await match(sized)
    if (!snap) break
    const spot = { ...sized, snap }
    if (!best || scoreOf(snap, aim) > scoreOf(best.snap, aim)) best = spot
    const found = { by, km: snap.lengthM / 1000 }
    if (found.km >= least && found.km <= most) break
    if (snap.similarity < RECOGNIZABLE) {
      // Panjang rute yang tidak berbentuk tidak mengatakan apa-apa tentang ukuran yang pas.
      if (shaped === null) break
      by = (by + shaped) / 2
      continue
    }
    if (snap.similarity < toBeat - GROWTH) break
    shaped = by
    if (found.km < aim) shorter = found
    else longer = found
    by = shorter && longer
      ? shorter.by + (longer.by - shorter.by) * (aim - shorter.km) / (longer.km - shorter.km)
      : by * aim / found.km
  }
  return best
}

/** Membesarkan gambarnya dari tempat mulainya, atau dari tengahnya kalau tempat mulainya bebas. */
function resize({ move, start }: Placement, by: number): Placement {
  const { pivot, dx, dy, scale } = move
  const center = { x: pivot.x + dx, y: pivot.y + dy }
  const from = start ?? center
  return {
    start,
    move: { ...move, scale: scale * by, dx: from.x + (center.x - from.x) * by - pivot.x, dy: from.y + (center.y - from.y) * by - pivot.y },
  }
}
