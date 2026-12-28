import type { ExpandResult } from '#shared/google-links'

/** Membuka short link lewat server situs ini, karena Google tidak mengizinkan browser membacanya. */
export async function openShortLink(url: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<ExpandResult> {
  try {
    const response = await fetch('/api/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    })
    const result = await response.json()
    if (result.ok || result.reason) return result
  }
  catch {
    // Koneksi putus, atau yang membalas bukan server situs ini.
  }
  return { ok: false, reason: 'unreachable' }
}
