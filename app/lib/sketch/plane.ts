import type { LatLon } from '../types'

/** Petak peta di zoom ini memuat semua jalan, sampai gang dan jalan setapak. */
export const TILE_ZOOM = 14
/** Panjang sisi satu petak dalam satuannya sendiri. Satu satuan sekitar 0,6 meter di khatulistiwa. */
export const TILE_UNITS = 4096
/** Satu satuan petak di zoom lain, dalam satuan bidang. Tiap mundur satu tingkat, petaknya dua kali lebih lebar. */
export const tileScale = (zoom: number) => 2 ** (TILE_ZOOM - zoom)

const WORLD_UNITS = 2 ** TILE_ZOOM * TILE_UNITS
const EQUATOR_M = 40_075_016.686

/**
 * Titik di bidang peta (Web Mercator), dalam satuan petak zoom 14. Sumbu y menunjuk ke selatan.
 * Semua hitungan gambar memakai bidang ini, karena bentuknya sama dengan yang terlihat di layar.
 */
export interface Point {
  x: number
  y: number
}

export function toPlane({ lat, lon }: LatLon): Point {
  return {
    x: (lon + 180) / 360 * WORLD_UNITS,
    y: (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * WORLD_UNITS,
  }
}

export function toLatLon({ x, y }: Point): LatLon {
  return {
    lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / WORLD_UNITS))) * 180 / Math.PI,
    lon: x / WORLD_UNITS * 360 - 180,
  }
}

/** Panjang satu satuan bidang dalam meter. Makin jauh dari khatulistiwa makin pendek. */
export function metersPerUnit(y: number): number {
  return EQUATOR_M / WORLD_UNITS / Math.cosh(Math.PI * (1 - 2 * y / WORLD_UNITS))
}

/** Lebar satu satuan bidang di layar, dalam piksel. */
export const pixelsPerUnit = (zoom: number) => 512 * 2 ** zoom / WORLD_UNITS
