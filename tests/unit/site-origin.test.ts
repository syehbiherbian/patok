import { describe, expect, it } from 'vitest'
import { siteOrigin } from '#shared/site-origin'

const opened = new URL('http://localhost:3000/?a=1')

describe('alamat situs', () => {
  it('memakai alamat yang sedang dibuka kalau tidak diatur', () => {
    expect(siteOrigin('', opened)).toBe('http://localhost:3000')
  })

  it.each(['https://patok.example', 'https://patok.example/', 'patok.example'])('membaca %s', (configured) => {
    expect(siteOrigin(configured, opened)).toBe('https://patok.example')
  })
})
