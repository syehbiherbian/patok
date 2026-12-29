export type Mode = 'jalan' | 'sepeda' | 'motor' | 'mobil'

export interface LatLon {
  lat: number
  lon: number
}

export interface Stop {
  /** Kosong kalau link hanya memuat koordinat, atau titiknya tidak disebut sama sekali. */
  name: string
  /** true untuk titik hasil geser, bukan titik awal, persinggahan, atau tujuan. */
  via: boolean
  /** Koordinat pasti, dari link atau dari user. */
  pos: LatLon | null
  /** Perkiraan dari ID fitur Google. Hanya untuk menaruh pin, tidak boleh masuk ke rute. */
  guess: LatLon | null
}

export type ModeIssue = 'missing' | 'unknown' | 'unsupported'

export interface ParsedLink {
  /** null berarti harus ditanyakan ke user. Jangan pernah diisi nilai default. */
  mode: Mode | null
  modeIssue: ModeIssue | null
  stops: Stop[]
  /** User memilih rute alternatif di Google Maps, yang bentuknya tidak ikut di link. */
  pickedAlternative: boolean
  /** Pusat peta di link, dipakai kalau sebuah titik tidak punya koordinat maupun perkiraan. */
  view: LatLon | null
}

export type ParseResult
  = | { ok: true, link: ParsedLink }
    | { ok: false, reason: 'not-directions' | 'my-maps' }

/**
 * Satu-satunya masukan yang diterima mesin rute. Mode dan semua koordinatnya wajib ada,
 * jadi rute tidak bisa dihitung dengan mode atau titik tebakan.
 */
export interface RouteRequest {
  mode: Mode
  stops: { pos: LatLon, via: boolean }[]
}

export interface TrackPoint extends LatLon {
  ele: number | null
}

export interface Route {
  mode: Mode
  distanceKm: number
  ascentM: number | null
  descentM: number | null
  hasToll: boolean
  line: TrackPoint[]
  /** Indeks titik terakhir tiap ruas di `line`. Ruas ke-i menghubungkan stop i dan i+1. */
  legEnds: number[]
}

export type RouteFailure
  = | { ok: false, reason: 'too-far', limitKm?: number }
    | { ok: false, reason: 'too-many-stops', maxStops?: number }
    | { ok: false, reason: 'no-path' | 'no-road-nearby' | 'rate-limited' | 'network' }
    /** Hanya untuk gambar: jalannya terlalu jarang untuk bentuknya, atau rutenya terlalu panjang. */
    | { ok: false, reason: 'no-roads' | 'too-big' }

export type RouteResult = { ok: true, route: Route } | RouteFailure

export interface RoadShare {
  label: string
  km: number
}

/** Ringkasan jalan di sepanjang rute, masing-masing dari yang terpanjang. */
export interface Roads {
  kinds: RoadShare[]
  surfaces: RoadShare[]
}

export type RoadsResult
  = | { ok: true, roads: Roads }
    | { ok: false, reason: 'rate-limited' | 'network' }
