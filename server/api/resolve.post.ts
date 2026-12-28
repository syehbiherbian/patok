import type { ExpandResult } from '#shared/google-links'
import { expandShortLink } from '../utils/expand-short-link'

const STATUS = { 'not-short-link': 400, 'not-found': 404, 'unreadable': 502, 'unreachable': 502 } as const

// Link dikirim lewat body POST dan tidak pernah dicatat, karena bisa memuat alamat rumah.
export default defineEventHandler(async (event): Promise<ExpandResult> => {
  const body = await readBody<{ url?: unknown } | null>(event).catch(() => null)
  const result = await expandShortLink(typeof body?.url === 'string' ? body.url : '')
  if (!result.ok) setResponseStatus(event, STATUS[result.reason])
  return result
})
