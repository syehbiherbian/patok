import type { Mode } from '../types'

export interface RoutingOptions {
  baseUrl: string
  /** Nama situs untuk pengelola server publik. Kosong berarti tidak dikirim. */
  clientId: string
  fetch?: typeof globalThis.fetch
}

const TIMEOUT_MS = 20_000

const PROFILES: Record<Mode, { costing: string, options?: Record<string, number> }> = {
  jalan: { costing: 'pedestrian' },
  sepeda: { costing: 'bicycle' },
  // Profil motor bawaan memilih jalan tol. `use_highways: 0` jangan ditambahkan: jalan arteri ikut
  // dihindari dan rutenya memutar jauh (Jakarta-Bandung 225 km, padahal cukup 176 km).
  motor: { costing: 'motorcycle', options: { use_tolls: 0 } },
  mobil: { costing: 'auto' },
}

/** Mengirim satu permintaan ke Valhalla dengan profil untuk mode ini. */
export function askValhalla(path: 'route' | 'trace_route' | 'trace_attributes', mode: Mode, body: object, options: RoutingOptions) {
  const send = options.fetch ?? globalThis.fetch
  const profile = PROFILES[mode]
  return send(`${options.baseUrl.replace(/\/$/, '')}/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(options.clientId && { 'x-client-id': options.clientId }),
    },
    body: JSON.stringify({
      ...body,
      costing: profile.costing,
      costing_options: profile.options && { [profile.costing]: profile.options },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
}
