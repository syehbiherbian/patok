import { describe, expect, it } from 'vitest'
import type { Stop } from '~/lib/types'
import { prepareRequest } from '~/lib/routing/request'

const monas: Stop = { name: 'Monas', via: false, pos: { lat: -6.1754, lon: 106.8272 }, guess: null }
const geser: Stop = { name: '', via: true, pos: { lat: -6.156, lon: 106.817 }, guess: null }
const kotaTua: Stop = { name: 'Kota Tua', via: false, pos: { lat: -6.1352, lon: 106.8133 }, guess: null }
const perkiraan: Stop = { name: 'Warung', via: false, pos: null, guess: { lat: -6.2, lon: 106.8 } }

describe('prepareRequest', () => {
  it('meneruskan mode dan titik apa adanya kalau semuanya pasti', () => {
    expect(prepareRequest('jalan', [monas, geser, kotaTua])).toEqual({
      mode: 'jalan',
      stops: [
        { pos: { lat: -6.1754, lon: 106.8272 }, via: false },
        { pos: { lat: -6.156, lon: 106.817 }, via: true },
        { pos: { lat: -6.1352, lon: 106.8133 }, via: false },
      ],
    })
  })

  it('tidak menebak mode kalau belum ada', () => {
    expect(prepareRequest(null, [monas, kotaTua])).toBeNull()
  })

  it('tidak memakai titik perkiraan sebagai koordinat', () => {
    expect(prepareRequest('motor', [monas, perkiraan])).toBeNull()
  })
})
