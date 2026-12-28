import { describe, expect, it } from 'vitest'
import { openShortLink } from '~/lib/gmaps/open-short-link'

const SHORT = 'https://maps.app.goo.gl/AbC'

describe('openShortLink', () => {
  it('mengirim link lewat body POST, supaya tidak tercatat di log akses', async () => {
    const calls: { url: string, init?: RequestInit }[] = []
    const result = await openShortLink(SHORT, async (url, init) => {
      calls.push({ url: String(url), init })
      return Response.json({ ok: true, url: 'https://www.google.com/maps/dir/A/B' })
    })
    expect(result).toEqual({ ok: true, url: 'https://www.google.com/maps/dir/A/B' })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('/api/resolve')
    expect(calls[0]!.init?.method).toBe('POST')
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ url: SHORT })
  })

  it('meneruskan alasan kegagalan dari server', async () => {
    const result = await openShortLink(SHORT, async () => Response.json({ ok: false, reason: 'not-found' }, { status: 404 }))
    expect(result).toEqual({ ok: false, reason: 'not-found' })
  })

  it.each([
    ['koneksi putus', async () => { throw new TypeError('Failed to fetch') }],
    ['server membalas halaman error', async () => new Response('<html>Bad gateway</html>', { status: 502 })],
    ['server membalas error tanpa alasan', async () => Response.json({ statusCode: 500 }, { status: 500 })],
  ])('melaporkan tidak terjangkau kalau %s', async (_, fetch) => {
    expect(await openShortLink(SHORT, fetch)).toEqual({ ok: false, reason: 'unreachable' })
  })
})
