import type { Stop } from '~/lib/types'
import { describe, expect, it } from 'vitest'
import { formatClimb, formatKm } from '~/lib/format'
import { labelStops, stopLetters, whereToLook } from '~/lib/stops'

const stop = (over: Partial<Stop> = {}): Stop => ({ name: '', via: false, pos: null, guess: null, ...over })
const MONAS = { lat: -6.1754, lon: 106.8272 }
const KOTA = { lat: -6.1352, lon: 106.8133 }

describe('nama dan huruf titik', () => {
  const stops = [stop(), stop({ via: true }), stop(), stop({ via: true }), stop({ name: 'Kota Tua' })]

  it('menyebut titik tanpa nama menurut perannya', () => {
    expect(labelStops(stops)).toEqual(['Titik awal', 'Titik geser', 'Persinggahan 1', 'Titik geser', 'Kota Tua'])
  })

  it('memberi huruf hanya ke titik utama, supaya urutannya sama dengan Google Maps', () => {
    expect(stopLetters(stops)).toEqual(['A', null, 'B', null, 'C'])
  })
})

describe('whereToLook', () => {
  it('memakai perkiraan lokasi dari dekat kalau ada', () => {
    expect(whereToLook(0, [stop({ guess: MONAS }), stop({ pos: KOTA })], KOTA)).toEqual({ center: MONAS, zoom: 16 })
  })

  it('memakai bagian peta yang terbuka saat link disalin', () => {
    expect(whereToLook(0, [stop(), stop({ pos: KOTA })], MONAS)).toEqual({ center: MONAS, zoom: 13 })
  })

  it('memakai titik tetangga yang sudah diketahui, mulai dari yang terdekat urutannya', () => {
    const stops = [stop({ pos: MONAS }), stop(), stop(), stop({ pos: KOTA })]
    expect(whereToLook(1, stops, null)).toEqual({ center: MONAS, zoom: 13 })
    expect(whereToLook(2, stops, null)).toEqual({ center: KOTA, zoom: 13 })
  })

  it('memakai perkiraan lokasi titik tetangga kalau koordinat pastinya belum ada', () => {
    expect(whereToLook(0, [stop(), stop({ guess: KOTA })], null)).toEqual({ center: KOTA, zoom: 13 })
  })

  it('menampilkan seluruh Indonesia kalau tidak ada petunjuk sama sekali', () => {
    const { center, zoom } = whereToLook(0, [stop(), stop()], null)
    expect(zoom).toBeLessThan(6)
    expect(center.lat).toBeCloseTo(-2.5, 0)
    expect(center.lon).toBeCloseTo(118, 0)
  })
})

describe('formatKm', () => {
  it.each([
    [0.347, '0,35'],
    [5.632, '5,63'],
    [6, '6'],
    [12.34, '12,3'],
    [162.8, '163'],
    [1187.4, '1.187'],
  ])('menulis %s km sebagai %s', (km, text) => {
    expect(formatKm(km)).toBe(text)
  })
})

describe('formatClimb', () => {
  it.each([
    [0, '0'],
    [27.4, '27'],
    [128, '130'],
    [2569, '2.600'],
  ])('membulatkan %s m jadi %s, karena data ketinggiannya memang kasar', (meters, text) => {
    expect(formatClimb(meters)).toBe(text)
  })
})
