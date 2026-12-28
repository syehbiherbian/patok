import { describe, expect, it } from 'vitest'
import { findMapsLink } from '~/lib/gmaps/extract'

describe('findMapsLink', () => {
  it('menemukan short link di ujung teks petunjuk arah dari Android', () => {
    const shared = `Dari Monumen Nasional
ke Museum Fatahillah

1. Ke utara di Jl. Medan Merdeka Barat
2. Terus ke Jl. Gajah Mada

Untuk rute terbaik dalam lalu lintas saat ini, buka https://maps.app.goo.gl/AbC123xyz?g_st=ac`
    expect(findMapsLink(shared)?.href).toBe('https://maps.app.goo.gl/AbC123xyz?g_st=ac')
  })

  it.each([
    ['tanpa https di depan', 'maps.app.goo.gl/AbC123xyz', 'https://maps.app.goo.gl/AbC123xyz'],
    ['diapit kurung dan titik', '(https://maps.app.goo.gl/AbC123xyz).', 'https://maps.app.goo.gl/AbC123xyz'],
    ['short link lama', 'https://goo.gl/maps/bWmHpSmnWGE2', 'https://goo.gl/maps/bWmHpSmnWGE2'],
    ['domain Google Indonesia', 'https://www.google.co.id/maps/dir/A/B', 'https://www.google.co.id/maps/dir/A/B'],
    ['menempel ke kata sebelumnya karena baris barunya hilang', 'ke Kota Tuahttps://maps.app.goo.gl/AbC123xyz', 'https://maps.app.goo.gl/AbC123xyz'],
    ['link lain di depannya', 'cek https://example.com/a lalu https://maps.google.com/?daddr=B', 'https://maps.google.com/?daddr=B'],
  ])('menerima link %s', (_, text, expected) => {
    expect(findMapsLink(text)?.href).toBe(expected)
  })

  it.each([
    'https://google.com.evil.io/maps/dir/A/B',
    'https://maps.app.goo.gl.evil.io/AbC',
    'https://notgoogle.com/maps/dir/A/B',
    'https://goo.gl/AbC123',
    'https://www.google.com/search?q=maps',
    'besok lari jam 5 di GBK',
    '',
  ])('mengabaikan teks tanpa link Google Maps: %s', (text) => {
    expect(findMapsLink(text)).toBeNull()
  })
})
