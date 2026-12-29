import type { Road } from '../app/lib/sketch/roads'
import { PbfWriter } from 'pbf'
import { TILE_UNITS } from '../app/lib/sketch/plane'

/** Jarak antarjalan di kota buatan, dalam satuan petak. Sekitar 76 meter. */
export const BLOCK = 128

/** Kota kotak-kotak yang jalannya lurus dan sama di tiap petak, jadi rutenya bisa diperiksa dengan pasti. */
export function cityRoads(tags: Road['tags'] = { class: 'minor' }, block = BLOCK): Road[] {
  return Array.from({ length: TILE_UNITS / block }, (_, i) => block / 2 + i * block).flatMap(at => [
    { tags, points: [0, at, TILE_UNITS, at] },
    { tags, points: [at, 0, at, TILE_UNITS] },
  ])
}

type Tag = Road['tags'][string]

/** Petak peta berformat Mapbox Vector Tile, seperti yang dikirim OpenFreeMap. Koordinatnya harus bulat. */
export function encodeTile(roads: Road[], layer = 'transportation'): Uint8Array {
  const keys = [...new Set(roads.flatMap(road => Object.keys(road.tags)))]
  const values = [...new Set(roads.flatMap(road => Object.values(road.tags)))]
  const tile = new PbfWriter()
  tile.writeMessage(3, (all, out) => {
    out.writeVarintField(15, 2)
    out.writeStringField(1, layer)
    for (const road of all) out.writeMessage(2, writeFeature, road)
    for (const key of keys) out.writeStringField(3, key)
    for (const value of values) out.writeMessage(4, writeValue, value)
    out.writeVarintField(5, TILE_UNITS)
  }, roads)
  return tile.finish()

  function writeFeature({ tags, points }: Road, out: PbfWriter) {
    // Tiap koordinat ditulis sebagai selisih dari titik sebelumnya.
    const steps = points.map((value, i) => zigzag(value - (points[i - 2] ?? 0)))
    out.writePackedVarint(2, Object.entries(tags).flatMap(([key, value]) => [keys.indexOf(key), values.indexOf(value)]))
    out.writeVarintField(3, 2)
    // Pindah ke titik pertama, lalu satu perintah untuk semua garis berikutnya.
    out.writePackedVarint(4, [9, ...steps.slice(0, 2), (points.length / 2 - 1) << 3 | 2, ...steps.slice(2)])
  }
}

const zigzag = (value: number) => value < 0 ? -value * 2 - 1 : value * 2

function writeValue(value: Tag, out: PbfWriter) {
  if (typeof value === 'string') out.writeStringField(1, value)
  else if (typeof value === 'boolean') out.writeBooleanField(7, value)
  else out.writeSVarintField(6, value)
}
