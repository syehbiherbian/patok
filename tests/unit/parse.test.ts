import { describe, expect, it } from 'vitest'
import type { ParsedLink } from '~/lib/types'
import { parseMapsLink } from '~/lib/gmaps/parse'
import { GOA_DRIVE, IPHONE_TWO_DESTINATIONS, IPHONE_WALK, PARIS_WALK, PERTH_NO_COORDS, SINGAPORE_TRANSIT_CUT } from '../fixtures/links'

function parse(link: string): ParsedLink {
  const result = parseMapsLink(new URL(link))
  if (!result.ok) throw new Error(`tidak terbaca: ${result.reason}`)
  return result.link
}

const TWO_POINTS = 'https://www.google.com/maps/dir/-6.1754,106.8272/-6.1352,106.8133'

describe('link desktop', () => {
  it('membaca mode, titik, dan titik geser sesuai urutannya', () => {
    const link = parse(PARIS_WALK)
    expect(link.mode).toBe('jalan')
    expect(link.stops).toEqual([
      { name: 'Tour Eiffel', via: false, pos: { lat: 48.8583701, lon: 2.2944813 }, guess: null },
      { name: '', via: true, pos: { lat: 48.8622221, lon: 2.3006785 }, guess: null },
      { name: '', via: true, pos: { lat: 48.8645685, lon: 2.3085378 }, guess: null },
      { name: '', via: true, pos: { lat: 48.868824, lon: 2.3101692 }, guess: null },
      { name: 'Place de la Concorde, 75008 Paris', via: false, pos: { lat: 48.8656331, lon: 2.3212357 }, guess: null },
    ])
  })

  it('mengambil koordinat dari path kalau tidak ada di data', () => {
    const link = parse(GOA_DRIVE)
    expect(link.mode).toBe('mobil')
    expect(link.stops.map(s => s.via)).toEqual([false, true, false])
    expect(link.stops[0]!.name).toContain('0 & 7/0, near Water')
    expect(link.stops[2]).toEqual({ name: '', via: false, pos: { lat: 15.7079393, lon: 73.710957 }, guess: null })
  })

  it('menjaga lintang negatif dan urutan titik geser di rute dengan persinggahan', () => {
    const link = parse('https://www.google.com/maps/dir/A/B/C/data=!4m30!4m29'
      + '!1m10!1m1!1s0x0:0x1!2m2!1d106.80!2d-6.21!3m4!1m2!1d106.81!2d-6.20!3s0x0:0x2'
      + '!1m10!1m1!1s0x0:0x3!2m2!1d106.82!2d-6.19!3m4!1m2!1d106.83!2d-6.18!3s0x0:0x4'
      + '!1m5!1m1!1s0x0:0x5!2m2!1d106.84!2d-6.17!3e1')
    expect(link.mode).toBe('sepeda')
    expect(link.stops.map(s => [s.name, s.pos!.lat, s.pos!.lon])).toEqual([
      ['A', -6.21, 106.80], ['', -6.20, 106.81], ['B', -6.19, 106.82], ['', -6.18, 106.83], ['C', -6.17, 106.84],
    ])
  })

  it('membedakan titik awal kosong dari tujuan, dan memberi perkiraan dari ID fitur', () => {
    const link = parse(PERTH_NO_COORDS)
    expect(link.stops).toHaveLength(2)
    expect(link.stops[0]).toEqual({ name: '', via: false, pos: null, guess: null })
    expect(link.stops[1]!.name).toBe('The Station, 1 Mends St, South Perth WA 6151')
    expect(link.stops[1]!.pos).toBeNull()
    // Mends St, South Perth ada di sekitar -31.973, 115.853.
    expect(link.stops[1]!.guess!.lat).toBeCloseTo(-31.973, 1)
    expect(link.stops[1]!.guess!.lon).toBeCloseTo(115.853, 1)
    expect(link.view).toEqual({ lat: -31.9614112, lon: 115.8523381 })
  })

  it('tetap membaca data yang terpotong', () => {
    const link = parse(SINGAPORE_TRANSIT_CUT)
    expect(link).toMatchObject({ mode: null, modeIssue: 'unsupported' })
    expect(link.stops[0]!.pos).toEqual({ lat: 1.3602094, lon: 103.9897598 })
    expect(link.stops[1]!.pos).toBeNull()
  })

  it.each([
    ['garis miring di ujung bukan titik', `${TWO_POINTS}/`, 2],
    ['tujuan yang belum diisi tetap satu titik', 'https://www.google.com/maps/dir/Monas/', 2],
    ['persen yang rusak tidak membuat gagal', 'https://www.google.com/maps/dir/Diskon+100%/B', 2],
  ])('%s', (_, link, count) => {
    expect(parse(link).stops).toHaveLength(count)
  })
})

describe('mode perjalanan', () => {
  it.each([
    ['!3e0', 'mobil', null],
    ['!3e1', 'sepeda', null],
    ['!3e2', 'jalan', null],
    ['!3e3', null, 'unsupported'],
    ['!3e4', null, 'unsupported'],
    ['!3e9', null, 'unknown'],
  ])('kode %s dibaca sebagai %s', (code, mode, modeIssue) => {
    expect(parse(`${TWO_POINTS}/data=!4m2!4m1${code}`)).toMatchObject({ mode, modeIssue })
  })

  it('tidak menebak mode kalau link tidak menyebutnya', () => {
    expect(parse(TWO_POINTS)).toMatchObject({ mode: null, modeIssue: 'missing' })
  })

  it('tidak tertukar dengan kode tampilan satelit', () => {
    expect(parse(`${TWO_POINTS}/data=!3m1!1e3!4m2!4m1!3e2`)).toMatchObject({ mode: 'jalan', modeIssue: null })
  })

  it.each([
    ['driving', 'mobil', null],
    ['walking', 'jalan', null],
    ['bicycling', 'sepeda', null],
    ['two-wheeler', 'motor', null],
    ['transit', null, 'unsupported'],
    ['hoverboard', null, 'unknown'],
  ])('travelmode=%s dibaca sebagai %s', (travelmode, mode, modeIssue) => {
    const link = `https://www.google.com/maps/dir/?api=1&origin=-6.1754,106.8272&destination=-6.1352,106.8133&travelmode=${travelmode}`
    expect(parse(link)).toMatchObject({ mode, modeIssue })
  })
})

describe('rute alternatif', () => {
  it.each([['!4m3!4m2!3e2!5i1', true], ['!4m3!4m2!3e2!5i0', false], ['!4m2!4m1!3e2', false]])('%s', (data, picked) => {
    expect(parse(`${TWO_POINTS}/data=${data}`).pickedAlternative).toBe(picked)
  })
})

describe('link resmi ?api=1', () => {
  it('menyusun titik awal, persinggahan, lalu tujuan', () => {
    const link = parse('https://www.google.com/maps/dir/?api=1&origin=Monas&destination=-6.1352,106.8133&waypoints=-6.18,106.82%7CGelora+Bung+Karno&travelmode=walking')
    expect(link.stops).toEqual([
      { name: 'Monas', via: false, pos: null, guess: null },
      { name: '', via: false, pos: { lat: -6.18, lon: 106.82 }, guess: null },
      { name: 'Gelora Bung Karno', via: false, pos: null, guess: null },
      { name: '', via: false, pos: { lat: -6.1352, lon: 106.8133 }, guess: null },
    ])
  })

  it('menandai titik awal kosong kalau origin tidak ada', () => {
    const link = parse('https://www.google.com/maps/dir/?api=1&destination=-6.1352,106.8133&travelmode=walking')
    expect(link.stops[0]).toEqual({ name: '', via: false, pos: null, guess: null })
    expect(link.stops).toHaveLength(2)
  })
})

describe('link iPhone', () => {
  it('membaca dirflg yang punya huruf tambahan dan koordinat di selatan khatulistiwa', () => {
    const link = parse(IPHONE_WALK)
    expect(link).toMatchObject({ mode: 'jalan', modeIssue: null })
    expect(link.stops).toEqual([
      { name: 'Monumen Nasional, Gambir, Jakarta Pusat', via: false, pos: { lat: -6.1754, lon: 106.8272 }, guess: null },
      { name: '', via: false, pos: { lat: -6.1352, lon: 106.8133 }, guess: null },
    ])
  })

  it('memisahkan beberapa tujuan dan memasangkan koordinatnya', () => {
    const link = parse(IPHONE_TWO_DESTINATIONS)
    expect(link.mode).toBe('sepeda')
    expect(link.stops.map(s => [s.name, s.pos])).toEqual([
      ['Monas', { lat: -6.1754, lon: 106.8272 }],
      ['Gelora Bung Karno', { lat: -6.2184, lon: 106.8019 }],
      ['Museum Fatahillah', { lat: -6.1352, lon: 106.8133 }],
    ])
  })

  it.each([['d', 'mobil', null], ['b', 'sepeda', null], ['w', 'jalan', null], ['r', null, 'unsupported'], ['l', null, 'unknown'], ['', null, 'missing']])(
    'dirflg=%s dibaca sebagai %s', (flag, mode, modeIssue) => {
      expect(parse(`https://maps.google.com/?saddr=-6.17,106.82&daddr=-6.13,106.81&dirflg=${flag}`)).toMatchObject({ mode, modeIssue })
    })

  it('tidak memasangkan koordinat kalau jumlahnya tidak cocok dengan jumlah titik', () => {
    const link = parse('https://maps.google.com/?saddr=A&daddr=B&geocode=FVjFof8dwA1eBg%3D%3D&dirflg=w')
    expect(link.stops.map(s => s.pos)).toEqual([null, null])
  })
})

describe('bukan link rute', () => {
  it.each([
    ['https://www.google.com/maps/place/Monas/@-6.1754,106.8272,17z', 'not-directions'],
    ['https://www.google.com/maps/@-6.1754,106.8272,17z', 'not-directions'],
    ['https://maps.google.com/?q=Monas', 'not-directions'],
    ['https://www.google.com/maps/dir/', 'not-directions'],
    ['https://www.google.com/maps/d/u/0/viewer?mid=1AbC', 'my-maps'],
  ])('%s', (link, reason) => {
    expect(parseMapsLink(new URL(link))).toEqual({ ok: false, reason })
  })
})
