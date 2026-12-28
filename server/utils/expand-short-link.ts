import type { ExpandResult } from '#shared/google-links'
import { isGoogleMapsPage, isShortLink } from '#shared/google-links'

const MAX_HOPS = 5
const TIMEOUT_MS = 8_000
// Dengan User-Agent browser, Google membalas halaman HTML tanpa header redirect.
const USER_AGENT = 'patok-gpx/0.1 (short link resolver)'

/**
 * Membuka short link Google Maps dan mengembalikan link panjangnya. Hanya alamat short link yang
 * pernah diakses: halaman Google Maps di ujungnya tidak dibuka, dan alamat lain ditolak.
 */
export async function expandShortLink(link: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<ExpandResult> {
  let url = toUrl(link)
  if (!url || !isShortLink(url)) return { ok: false, reason: 'not-short-link' }

  for (let hop = 0; hop < MAX_HOPS; hop++) {
    let response: Response
    try {
      response = await fetch(url.href, {
        redirect: 'manual',
        headers: { 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    }
    catch {
      return { ok: false, reason: 'unreachable' }
    }
    await response.body?.cancel()
    if (response.status === 404) return { ok: false, reason: 'not-found' }

    const target = toUrl(response.headers.get('location') ?? '')
    if (!target) return { ok: false, reason: 'unreadable' }
    // Tujuannya hanya dibaca, tidak dibuka, jadi aman menaikkan http ke https di sini.
    if (target.protocol === 'http:') target.protocol = 'https:'
    if (isGoogleMapsPage(target)) return { ok: true, url: target.href }
    if (!isShortLink(target)) return { ok: false, reason: 'unreadable' }
    url = target
  }
  return { ok: false, reason: 'unreadable' }
}

function toUrl(text: string): URL | null {
  return URL.canParse(text) ? new URL(text) : null
}
