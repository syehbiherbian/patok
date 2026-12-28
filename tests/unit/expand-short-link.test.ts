import { describe, expect, it } from 'vitest'
import { expandShortLink } from '../../server/utils/expand-short-link'

const MAPS = 'https://www.google.com/maps/dir/A/B/data=!4m2!4m1!3e2'

/** Pengganti server Google: tiap alamat punya jawaban sendiri, dan alamat lain dianggap kebocoran. */
function google(pages: Record<string, () => Response | Promise<Response>>) {
  const calls: { url: string, init: RequestInit }[] = []
  const fetch = async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init })
    const page = pages[String(url)]
    if (!page) throw new Error(`alamat tak terduga dibuka: ${url}`)
    return page()
  }
  return { fetch, calls }
}

const redirect = (location: string) => () => new Response(null, { status: 302, headers: { location } })

describe('expandShortLink', () => {
  it('mengembalikan link panjang tanpa membuka halaman Google Maps-nya', async () => {
    const { fetch, calls } = google({ 'https://maps.app.goo.gl/AbC': redirect(MAPS) })
    expect(await expandShortLink('https://maps.app.goo.gl/AbC', fetch)).toEqual({ ok: true, url: MAPS })
    expect(calls.map(c => c.url)).toEqual(['https://maps.app.goo.gl/AbC'])
  })

  it('menerima tujuan Google Maps yang masih ditulis dengan http', async () => {
    const { fetch } = google({ 'https://maps.app.goo.gl/AbC': redirect('http://maps.google.com/?saddr=A&daddr=B&dirflg=w') })
    expect(await expandShortLink('https://maps.app.goo.gl/AbC', fetch))
      .toEqual({ ok: true, url: 'https://maps.google.com/?saddr=A&daddr=B&dirflg=w' })
  })

  it('mengikuti short link yang menunjuk ke short link lain', async () => {
    const { fetch } = google({
      'https://goo.gl/maps/Lama': redirect('https://maps.app.goo.gl/Baru'),
      'https://maps.app.goo.gl/Baru': redirect(MAPS),
    })
    expect(await expandShortLink('https://goo.gl/maps/Lama', fetch)).toEqual({ ok: true, url: MAPS })
  })

  it.each([
    'https://evil.test/',
    'http://169.254.169.254/latest/meta-data/',
    'https://maps.app.goo.gl:8443/AbC',
    'https://www.google.com/maps/dir/A/B',
    'bukan link',
  ])('menolak alamat selain short link tanpa membukanya: %s', async (url) => {
    const { fetch, calls } = google({})
    expect(await expandShortLink(url, fetch)).toEqual({ ok: false, reason: 'not-short-link' })
    expect(calls).toHaveLength(0)
  })

  it('tidak mengikuti redirect ke luar Google', async () => {
    const { fetch, calls } = google({ 'https://maps.app.goo.gl/AbC': redirect('https://evil.test/maps/dir/A/B') })
    expect(await expandShortLink('https://maps.app.goo.gl/AbC', fetch)).toEqual({ ok: false, reason: 'unreadable' })
    expect(calls).toHaveLength(1)
  })

  it('berhenti kalau redirect-nya berputar', async () => {
    const { fetch, calls } = google({ 'https://maps.app.goo.gl/Putar': redirect('https://maps.app.goo.gl/Putar') })
    expect(await expandShortLink('https://maps.app.goo.gl/Putar', fetch)).toEqual({ ok: false, reason: 'unreadable' })
    expect(calls).toHaveLength(5)
  })

  it.each([
    ['link sudah tidak ada', () => new Response(null, { status: 404 }), 'not-found'],
    ['Google membalas halaman tanpa redirect', () => new Response('<html>', { status: 200 }), 'unreadable'],
    ['Google tidak bisa dihubungi', () => Promise.reject(new TypeError('fetch failed')), 'unreachable'],
  ])('%s', async (_, page, reason) => {
    const { fetch } = google({ 'https://maps.app.goo.gl/AbC': page })
    expect(await expandShortLink('https://maps.app.goo.gl/AbC', fetch)).toEqual({ ok: false, reason })
  })

  it('tidak menyamar sebagai browser, karena Google lalu membalas halaman tanpa redirect', async () => {
    const { fetch, calls } = google({ 'https://maps.app.goo.gl/AbC': redirect(MAPS) })
    await expandShortLink('https://maps.app.goo.gl/AbC', fetch)
    const agent = new Headers(calls[0]!.init.headers).get('user-agent')
    expect(agent).toBeTruthy()
    expect(agent).not.toMatch(/mozilla|chrome|safari/i)
    expect(calls[0]!.init.redirect).toBe('manual')
  })
})
