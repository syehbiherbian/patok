import type { RoadsResult, RoadShare, Route } from '../types'
import type { RoutingOptions } from './server'
import { distanceMeters } from '../geo'
import { encodePolyline } from './polyline'
import { askValhalla } from './server'

interface Edge {
  length: number
  use: string
  road_class: string
  surface: string
}

const OTHER = 'Lainnya'

/**
 * Server menolak garis di atas 200 km, padahal rute dari gambar boleh sedikit lebih panjang. Dengan titik
 * yang lebih jarang, belokan di antaranya tidak ikut terukur dan jalannya tetap dikenali.
 */
const LONG = { km: 195, stepM: 200 }

// Dilihat lebih dulu daripada kelas jalannya. Trotoar di tepi jalan utama tetap jalur pejalan kaki.
const BY_USE: Record<string, string> = {
  cycleway: 'Jalur sepeda',
  footway: 'Jalur pejalan kaki',
  sidewalk: 'Jalur pejalan kaki',
  pedestrian: 'Jalur pejalan kaki',
  pedestrian_crossing: 'Jalur pejalan kaki',
  steps: 'Jalur pejalan kaki',
  path: 'Jalan setapak',
  mountain_bike: 'Jalan setapak',
  bridleway: 'Jalan setapak',
  track: 'Jalan kebun atau hutan',
  ferry: 'Feri',
  'rail-ferry': 'Feri',
}

const BY_CLASS: Record<string, string> = {
  motorway: 'Tol atau bebas hambatan',
  trunk: 'Jalan utama',
  primary: 'Jalan utama',
  secondary: 'Jalan penghubung',
  tertiary: 'Jalan penghubung',
  unclassified: 'Jalan kecil',
  residential: 'Jalan kecil',
  service_other: 'Jalan kecil',
}

const BY_SURFACE: Record<string, string> = {
  paved_smooth: 'Aspal, beton, atau paving',
  paved: 'Aspal, beton, atau paving',
  paved_rough: 'Batu tata',
  compacted: 'Kerikil padat',
  gravel: 'Kerikil',
  dirt: 'Tanah atau alami',
  path: 'Tanah atau alami',
}

/** Tipe dan permukaan jalan di sepanjang garis yang sudah dihitung. Rutenya sendiri tidak berubah. */
export async function fetchRoads(route: Route, options: RoutingOptions): Promise<RoadsResult> {
  try {
    const response = await askValhalla('trace_attributes', route.mode, {
      encoded_polyline: encodePolyline(route.distanceKm > LONG.km ? thin(route.line, LONG.stepM) : route.line),
      // `edge_walk` saja ditolak kalau rutenya punya titik di tengah.
      shape_match: 'walk_or_snap',
      filters: { action: 'include', attributes: ['edge.length', 'edge.use', 'edge.road_class', 'edge.surface'] },
    }, options)
    if (response.status === 429) return { ok: false, reason: 'rate-limited' }
    const { edges = [] }: { edges?: Edge[] } = await response.json()
    const matchedKm = edges.reduce((sum, edge) => sum + edge.length, 0)
    // Kalau hanya sebagian garis yang dikenali, persentasenya tidak mewakili rute ini.
    if (matchedKm === 0 || matchedKm < route.distanceKm * 0.9) return { ok: false, reason: 'network' }
    return {
      ok: true,
      roads: {
        kinds: sumBy(edges, edge => BY_USE[edge.use] ?? BY_CLASS[edge.road_class]),
        surfaces: sumBy(edges, edge => BY_SURFACE[edge.surface]),
      },
    }
  }
  catch {
    return { ok: false, reason: 'network' }
  }
}

/** Garis yang sama dengan titik berjarak paling sedikit `stepM`. Kedua ujungnya selalu ikut. */
function thin(line: Route['line'], stepM: number) {
  let last = line[0]!
  return line.filter((point, i) => {
    if (i > 0 && i < line.length - 1 && distanceMeters(last, point) < stepM) return false
    last = point
    return true
  })
}

/** Panjang tiap kelompok, dari yang terpanjang. */
function sumBy(edges: Edge[], labelOf: (edge: Edge) => string | undefined): RoadShare[] {
  const lengths = new Map<string, number>()
  for (const edge of edges) {
    const label = labelOf(edge) ?? OTHER
    lengths.set(label, (lengths.get(label) ?? 0) + edge.length)
  }
  return [...lengths].map(([label, km]) => ({ label, km })).sort((a, b) => b.km - a.km)
}
