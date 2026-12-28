// Dipakai browser untuk mengenali link, dan server untuk membatasi alamat yang boleh dibuka.
// `host` dipakai, bukan `hostname`, supaya alamat dengan port lain ikut ditolak.

/** Hasil membuka short link, dari server ke browser. */
export type ExpandResult
  = | { ok: true, url: string }
    | { ok: false, reason: 'not-short-link' | 'not-found' | 'unreadable' | 'unreachable' }

const GOOGLE_HOST = /^(?:www\.|maps\.)?google\.(?:com|[a-z]{2}|com?\.[a-z]{2})$/

export function isShortLink(url: URL): boolean {
  if (url.protocol !== 'https:') return false
  if (url.host === 'maps.app.goo.gl') return url.pathname.length > 1
  return url.host === 'goo.gl' && /^\/maps\/./.test(url.pathname)
}

export function isGoogleMapsPage(url: URL): boolean {
  if (url.protocol !== 'https:' || !GOOGLE_HOST.test(url.host)) return false
  return url.host.startsWith('maps.') || /^\/maps(?:\/|$)/.test(url.pathname)
}
