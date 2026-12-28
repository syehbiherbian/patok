import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { Route, Stop } from '~/lib/types'
import { buildGpx, gpxFileName } from '~/lib/gpx/build'

const XSD = fileURLToPath(new URL('../fixtures/gpx-1.1.xsd', import.meta.url))

const stop = (name: string, via = false): Stop => ({ name, via, pos: { lat: -6.1754, lon: 106.8272 }, guess: null })
const STOPS: Stop[] = [
  stop('Monas & "Taman" <Barat>'),
  { name: '', via: true, pos: { lat: -6.156, lon: 106.817 }, guess: null },
  { name: 'Museum Fatahillah, Jakarta', via: false, pos: { lat: -6.1352, lon: 106.8133 }, guess: null },
]
const ROUTE: Route = {
  mode: 'jalan',
  distanceKm: 6.041,
  ascentM: 30,
  descentM: 20,
  hasToll: false,
  line: [
    { lat: -6.175298, lon: 106.827173, ele: 2.5 },
    { lat: -6.1558, lon: 106.817, ele: null },
    { lat: -6.135033, lon: 106.812955, ele: 7.46 },
  ],
  legEnds: [1, 2],
}

/** Memvalidasi dengan xmllint terhadap skema resmi GPX 1.1, dan melempar error kalau tidak valid. */
function validate(gpx: string) {
  const dir = mkdtempSync(join(tmpdir(), 'gpx-'))
  try {
    writeFileSync(join(dir, 'rute.gpx'), gpx)
    execFileSync('xmllint', ['--noout', '--schema', XSD, join(dir, 'rute.gpx')], { stdio: 'pipe' })
  }
  finally {
    rmSync(dir, { recursive: true })
  }
}

describe('buildGpx', () => {
  it('valid terhadap skema resmi, termasuk kalau nama tempat memuat karakter khusus XML', () => {
    expect(() => validate(buildGpx(ROUTE, STOPS))).not.toThrow()
  })

  it('tetap valid kalau nama dari link memuat karakter kontrol', () => {
    expect(() => validate(buildGpx(ROUTE, [stop('Monas\u0000\u0007'), STOPS[2]!]))).not.toThrow()
  })

  it.each([
    ['jalan', 'walking', 'jalan kaki'],
    ['sepeda', 'cycling', 'sepeda'],
    ['motor', 'motorcycling', 'motor'],
    ['mobil', 'driving', 'mobil'],
  ] as const)('menulis mode %s sebagai %s, di tipe dan di namanya', (mode, type, label) => {
    const gpx = buildGpx({ ...ROUTE, mode }, STOPS)
    expect(gpx.match(/<type>.*<\/type>/g)).toEqual([`<type>${type}</type>`])
    expect(gpx).toContain(`ke Museum Fatahillah (${label})</name>`)
  })

  it('rute dari gambar tidak punya titik bernama, jadi namanya dari gambarnya', () => {
    const gpx = buildGpx({ ...ROUTE, legEnds: [2] }, [], 'Kucing')
    expect(() => validate(gpx)).not.toThrow()
    expect(gpx.match(/<name>.*<\/name>/g)).toEqual(['<name>Kucing (jalan kaki)</name>', '<name>Kucing (jalan kaki)</name>'])
    expect(gpx).not.toContain('<wpt')
  })

  it('menulis setiap titik garis dengan koordinat dan elevasinya', () => {
    const points = buildGpx(ROUTE, STOPS).match(/<trkpt.*?(?:\/>|<\/trkpt>)/g)
    expect(points).toEqual([
      '<trkpt lat="-6.175298" lon="106.827173"><ele>2.5</ele></trkpt>',
      '<trkpt lat="-6.155800" lon="106.817000"/>',
      '<trkpt lat="-6.135033" lon="106.812955"><ele>7.5</ele></trkpt>',
    ])
  })

  it('menulis titik utama sebagai waypoint, tanpa titik geser', () => {
    const gpx = buildGpx(ROUTE, STOPS)
    expect(gpx.match(/<wpt /g)).toHaveLength(2)
    expect(gpx).toContain('<name>Monas &amp; &quot;Taman&quot; &lt;Barat&gt;</name>')
  })

  it('tidak memuat waktu, supaya tidak dikira rekaman aktivitas', () => {
    expect(buildGpx(ROUTE, STOPS)).not.toContain('<time>')
  })
})

describe('gpxFileName', () => {
  it.each([
    ['memotong alamat di koma pertama', ['Monumen Nasional, Gambir', 'Kota Tua'], 'monumen-nasional-ke-kota-tua-jalan.gpx'],
    ['membuang aksen dan simbol', ['Café L\'Étoile', 'Jl. H. Juanda No. 5'], 'cafe-l-etoile-ke-jl-h-juanda-no-5-jalan.gpx'],
    ['memakai nama umum untuk titik tanpa nama', ['', ''], 'titik-awal-ke-tujuan-jalan.gpx'],
    ['memakai nama umum kalau hurufnya tidak bisa ditulis', ['東京駅', 'Monas'], 'titik-awal-ke-monas-jalan.gpx'],
    ['membatasi nama yang sangat panjang', ['a'.repeat(60), 'Monas'], `${'a'.repeat(40)}-ke-monas-jalan.gpx`],
  ])('%s', (_, names, expected) => {
    expect(gpxFileName('jalan', [stop(names[0]!), stop('', true), stop(names[1]!)])).toBe(expected)
  })

  it.each([
    ['Kucing', 'kucing-jalan.gpx'],
    ['HALO ♥ 7', 'halo-7-jalan.gpx'],
    ['♥', 'gambar-rute-jalan.gpx'],
  ])('rute dari gambar memakai nama gambarnya: %s', (title, expected) => {
    expect(gpxFileName('jalan', [], title)).toBe(expected)
  })
})
