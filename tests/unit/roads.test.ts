import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Mode, Route } from '~/lib/types'
import { distanceMeters } from '~/lib/geo'
import { decodePolyline } from '~/lib/routing/polyline'
import { fetchRoads } from '~/lib/routing/roads'

// Jawaban asli untuk jalan kaki 3,5 km di Bromo.
const BROMO = JSON.parse(readFileSync(new URL('../fixtures/valhalla-roads.json', import.meta.url), 'utf8'))

const route = (mode: Mode = 'jalan'): Route => {
  const line = decodePolyline(BROMO.shape).map(p => ({ ...p, ele: null }))
  return { mode, distanceKm: BROMO.distanceKm, ascentM: null, descentM: null, hasToll: false, line, legEnds: [line.length - 1] }
}

function server(answer: () => Response | Promise<Response>) {
  const calls: { url: string, headers: Headers, body: any }[] = []
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) })
    return answer()
  }
  return { calls, options: { baseUrl: 'https://rute.test/', clientId: 'patok.test', fetch } }
}

const edges = (...list: { length: number, use?: string, road_class?: string, surface?: string }[]) =>
  () => Response.json({ edges: list.map(e => ({ use: 'road', road_class: 'primary', surface: 'paved_smooth', ...e })) })

describe('permintaan data jalan', () => {
  it.each([
    ['jalan', 'pedestrian', undefined],
    ['sepeda', 'bicycle', undefined],
    ['motor', 'motorcycle', { motorcycle: { use_tolls: 0 } }],
    ['mobil', 'auto', undefined],
  ] as const)('mode %s memakai profil %s dan garis yang tampil di peta', async (mode, costing, options) => {
    const { calls, options: io } = server(() => Response.json(BROMO.answer))
    await fetchRoads(route(mode), io)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://rute.test/trace_attributes')
    expect(calls[0]!.headers.get('x-client-id')).toBe('patok.test')
    // edge_walk saja ditolak server kalau rutenya punya titik di tengah.
    expect(calls[0]!.body).toMatchObject({ costing, encoded_polyline: BROMO.shape, shape_match: 'walk_or_snap' })
    expect(calls[0]!.body.costing_options).toEqual(options)
  })

  it('garis di sekitar 200 km dikirim dengan titik yang lebih jarang, supaya tidak melewati batas server', async () => {
    // Berkelok seratus meter ke kiri dan ke kanan, jadi panjang rutenya jauh melebihi garis lurusnya.
    const line = Array.from({ length: 4100 }, (_, i) => ({ lat: -6 + i % 2 * 0.0003, lon: 106 + i * 0.00033, ele: null }))
    const km = (points: { lat: number, lon: number }[]) => points.slice(1).reduce((sum, point, i) => sum + distanceMeters(points[i]!, point), 0) / 1000
    const long = { ...route(), line, distanceKm: km(line) }
    expect(long.distanceKm).toBeGreaterThan(200)
    const { calls, options } = server(edges({ length: long.distanceKm }))
    expect((await fetchRoads(long, options)).ok).toBe(true)
    const sent = decodePolyline(calls[0]!.body.encoded_polyline)
    expect(km(sent)).toBeLessThan(200)
    expect(sent.at(0)!.lon).toBeCloseTo(line.at(0)!.lon, 5)
    expect(sent.at(-1)!.lon).toBeCloseTo(line.at(-1)!.lon, 5)
    const gaps = sent.slice(1).map((point, i) => distanceMeters(sent[i]!, point))
    expect(Math.max(...gaps)).toBeLessThan(260)
  })
})

describe('ringkasan jalan', () => {
  it('menjumlahkan jawaban asli per tipe dan permukaan, dari yang terpanjang', async () => {
    const result = await fetchRoads(route(), server(() => Response.json(BROMO.answer)).options)
    if (!result.ok) throw new Error(result.reason)
    const round = (list: { label: string, km: number }[]) => list.map(({ label, km }) => [label, Number(km.toFixed(2))])
    expect(round(result.roads.kinds)).toEqual([
      ['Jalan kebun atau hutan', 1.47],
      ['Jalan kecil', 0.96],
      ['Jalan setapak', 0.55],
      ['Jalur pejalan kaki', 0.45],
      ['Jalan penghubung', 0.05],
    ])
    expect(round(result.roads.surfaces)).toEqual([
      ['Kerikil', 1.59],
      ['Aspal, beton, atau paving', 1.11],
      ['Tanah atau alami', 0.43],
      ['Kerikil padat', 0.34],
    ])
  })

  it.each([
    [{ use: 'road', road_class: 'motorway' }, 'Tol atau bebas hambatan'],
    [{ use: 'ramp', road_class: 'trunk' }, 'Jalan utama'],
    [{ use: 'road', road_class: 'tertiary' }, 'Jalan penghubung'],
    [{ use: 'living_street', road_class: 'residential' }, 'Jalan kecil'],
    [{ use: 'cycleway', road_class: 'service_other' }, 'Jalur sepeda'],
    [{ use: 'pedestrian_crossing', road_class: 'service_other' }, 'Jalur pejalan kaki'],
    [{ use: 'ferry', road_class: 'primary' }, 'Feri'],
    [{ use: 'baru', road_class: 'baru' }, 'Lainnya'],
  ])('%o disebut %s', async (edge, label) => {
    const result = await fetchRoads(route(), server(edges({ length: BROMO.distanceKm, ...edge })).options)
    expect(result).toMatchObject({ ok: true, roads: { kinds: [{ label }] } })
  })
})

describe('data jalan gagal', () => {
  it.each([
    ['terlalu banyak permintaan', () => new Response('Too Many Requests', { status: 429 }), 'rate-limited'],
    ['garisnya tidak dikenali', () => Response.json({ error_code: 443 }, { status: 400 }), 'network'],
    ['koneksi putus', () => Promise.reject(new TypeError('Failed to fetch')), 'network'],
    ['jawabannya kosong', () => Response.json({}), 'network'],
    // Persentase dari separuh rute akan tampak seperti persentase seluruh rute.
    ['yang dikenali hanya sebagian rute', edges({ length: 1.7 }), 'network'],
  ])('%s: melaporkan sebabnya, dan tidak mencoba mode lain', async (_, answer, reason) => {
    const { calls, options } = server(answer)
    expect(await fetchRoads(route(), options)).toEqual({ ok: false, reason })
    expect(calls).toHaveLength(1)
  })
})
