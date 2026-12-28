import { describe, expect, it } from 'vitest'
import type { Road } from '~/lib/sketch/roads'
import type { Mode } from '~/lib/types'
import { TILE_UNITS } from '~/lib/sketch/plane'
import { levelOf, oneWay, readRoads, reluctance } from '~/lib/sketch/roads'
import { cityRoads, encodeTile } from '../city'

const road = (tags: Road['tags'], ...points: number[]): Road => ({ tags, points: points.length ? points : [0, 0, 100, 0] })

describe('membaca petak peta', () => {
  it('mengambil tiap jalan beserta keterangannya', () => {
    const roads = [road({ class: 'minor', oneway: 1 }, 10, 20, 300, 40, 500, 60), road({ class: 'path', subclass: 'steps' }, 0, 4096, 4096, 0)]
    expect(readRoads(encodeTile(roads))).toEqual(roads)
  })

  it('memotong jalan tepat di tepi petak, supaya tidak ganda dengan petak sebelahnya', () => {
    const [cut] = readRoads(encodeTile([road({ class: 'minor' }, -64, 100, TILE_UNITS + 64, 100)]))
    expect(cut!.points).toEqual([0, 100, TILE_UNITS, 100])
  })

  it('memisahkan jalan yang keluar lalu masuk lagi', () => {
    const pieces = readRoads(encodeTile([road({ class: 'minor' }, 100, 50, 100, -50, 300, -50, 300, 50)]))
    expect(pieces.map(piece => piece.points)).toEqual([[100, 50, 100, 0], [300, 0, 300, 50]])
    const bounced = readRoads(encodeTile([road({ class: 'minor' }, 100, 50, 200, -50, 300, 50)]))
    expect(bounced.map(piece => piece.points)).toEqual([[100, 50, 150, 0], [250, 0, 300, 50]])
  })

  it('membuang jalan yang seluruhnya di luar petak', () => {
    expect(readRoads(encodeTile([road({ class: 'minor' }, 10, -20, 500, -20)]))).toEqual([])
  })

  it('menganggap petak tanpa jalan sebagai kosong', () => {
    expect(readRoads(new Uint8Array())).toEqual([])
    expect(readRoads(encodeTile(cityRoads(), 'water'))).toEqual([])
  })
})

describe('jalan yang boleh dilewati tiap mode', () => {
  const allowed = (tags: Road['tags']) => (['jalan', 'sepeda', 'motor', 'mobil'] as Mode[]).filter(mode => reluctance(road(tags), mode) > 0)

  it.each<[string, Road['tags'], Mode[]]>([
    ['jalan kecil', { class: 'minor' }, ['jalan', 'sepeda', 'motor', 'mobil']],
    ['jalan tol', { class: 'motorway', toll: 1 }, ['mobil']],
    ['jalan bebas hambatan tanpa tol', { class: 'motorway' }, ['motor', 'mobil']],
    ['trotoar', { class: 'path', subclass: 'footway' }, ['jalan']],
    ['tangga', { class: 'path', subclass: 'steps' }, ['jalan']],
    ['jalur sepeda', { class: 'path', subclass: 'cycleway' }, ['jalan', 'sepeda']],
    ['peron stasiun', { class: 'path', subclass: 'platform' }, []],
    ['jalan yang ditutup', { class: 'minor', access: 'no' }, []],
    ['jalan khusus pejalan kaki', { class: 'minor', access: 'no', foot: 'yes' }, ['jalan']],
    ['jalan yang melarang pejalan kaki', { class: 'primary', foot: 'no' }, ['sepeda', 'motor', 'mobil']],
    ['jalan yang melarang sepeda', { class: 'primary', bicycle: 'no' }, ['jalan', 'motor', 'mobil']],
    ['rel kereta', { class: 'rail' }, []],
    ['lorong di dalam gedung', { class: 'path', subclass: 'footway', indoor: 1 }, []],
  ])('%s', (_, tags, modes) => {
    expect(allowed(tags)).toEqual(modes)
  })

  it('jalan satu arah mengikat kendaraan, tidak mengikat pejalan kaki', () => {
    const forward = road({ class: 'minor', oneway: 1 })
    expect(oneWay(forward, 'jalan')).toBe(0)
    expect(oneWay(forward, 'sepeda')).toBe(1)
    expect(oneWay(forward, 'motor')).toBe(1)
    expect(oneWay(road({ class: 'minor', oneway: -1 }), 'mobil')).toBe(-1)
    expect(oneWay(road({ class: 'minor' }), 'mobil')).toBe(0)
  })

  it('jalan layang tidak setingkat dengan jalan di bawahnya', () => {
    expect(levelOf(road({ class: 'primary', brunnel: 'bridge', layer: 1 }))).not.toBe(levelOf(road({ class: 'minor' })))
  })
})
