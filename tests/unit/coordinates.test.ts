import { describe, expect, it } from 'vitest'
import { guessFromFeatureId } from '~/lib/gmaps/feature-id'
import { decodeGeocodeEntry } from '~/lib/gmaps/geocode-param'

describe('decodeGeocodeEntry', () => {
  // Byte-nya disusun manual: 0x15 + lintang int32 LE, 0x1d + bujur int32 LE.
  it.each([
    ['lintang negatif', 'FVjFof8dwA1eBg==', { lat: -6.1754, lon: 106.8272 }],
    ['tanpa padding', 'FWBiov8ddNddBg', { lat: -6.1352, lon: 106.8133 }],
    ['dengan ID fitur di belakangnya', 'FVjFof8dwA1eBiktsWTn0vVpLjHIvOng4dYqPQ==', { lat: -6.1754, lon: 106.8272 }],
    ['base64url dari link asli', 'Ff1l0wIdoTogASl9mr0Ko-FBRzEtb8f5vkFUig==', { lat: 47.408637, lon: 18.889377 }],
  ])('membaca koordinat %s', (_, entry, expected) => {
    expect(decodeGeocodeEntry(entry)).toEqual(expected)
  })

  it.each([['terpotong', 'FQi8EwId'], ['kosong', ''], ['bukan base64', '***']])('mengembalikan null kalau %s', (_, entry) => {
    expect(decodeGeocodeEntry(entry)).toBeNull()
  })
})

describe('guessFromFeatureId', () => {
  // Koordinat pembandingnya dari link Google yang sama, bukan dari kode ini.
  it.each([
    ['Palais Garnier', '0x47e66e30d4668339:0xa9abf21c286d0767', 48.8719697, 2.3316014],
    ['titik di Pretoria (lintang negatif)', '0x1e9560c06dba5b73:0x57122f60632be1a1', -25.7832822, 28.274954],
  ])('mendekati lokasi %s', (_, id, lat, lon) => {
    const guess = guessFromFeatureId(id)
    expect(Math.abs(guess!.lat - lat)).toBeLessThan(0.005)
    expect(Math.abs(guess!.lon - lon)).toBeLessThan(0.005)
  })

  it.each(['0x0:0x8ddca9ee380ef7e0', 'ChIJ12345', '', '0xZZ:0x1'])('mengembalikan null untuk ID tanpa lokasi: %s', (id) => {
    expect(guessFromFeatureId(id)).toBeNull()
  })
})
