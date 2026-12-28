import { describe, expect, it } from 'vitest'
import { isGoogleMapsPage, isShortLink } from '#shared/google-links'

describe('isGoogleMapsPage', () => {
  it.each([
    'https://www.google.com/maps/dir/A/B',
    'https://google.co.id/maps',
    'https://maps.google.com/?daddr=B',
  ])('menerima %s', (link) => {
    expect(isGoogleMapsPage(new URL(link))).toBe(true)
  })

  it.each([
    'https://notgoogle.com/maps/dir/A/B',
    'https://evil.google.com/maps/dir/A/B',
    'https://google.com.evil.io/maps/dir/A/B',
    'https://www.google.com:8443/maps/dir/A/B',
    'http://www.google.com/maps/dir/A/B',
    'https://www.google.com/mapsevil',
  ])('menolak %s', (link) => {
    expect(isGoogleMapsPage(new URL(link))).toBe(false)
  })
})

describe('isShortLink', () => {
  it.each([
    'https://evil-maps.app.goo.gl/AbC',
    'https://maps.app.goo.gl:8443/AbC',
    'https://maps.app.goo.gl/',
    'https://goo.gl/AbC',
    'http://maps.app.goo.gl/AbC',
  ])('menolak %s', (link) => {
    expect(isShortLink(new URL(link))).toBe(false)
  })
})
