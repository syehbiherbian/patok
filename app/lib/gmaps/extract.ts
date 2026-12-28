import { isGoogleMapsPage, isShortLink } from '#shared/google-links'

const CANDIDATE = /(?<![\w.-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:goo\.gl|google\.[a-z.]+)\/[^\s<>"]*/gi

/**
 * Mencari link Google Maps pertama di teks apa pun. Aplikasi Android bisa membagikan
 * petunjuk arah panjang dengan link di ujungnya, jadi teksnya tidak selalu berupa link saja.
 */
export function findMapsLink(text: string): URL | null {
  for (const [candidate] of text.matchAll(CANDIDATE)) {
    const url = toUrl(candidate)
    if (url && (isShortLink(url) || isGoogleMapsPage(url))) return url
  }
  return null
}

function toUrl(candidate: string): URL | null {
  let link = candidate.replace(/[.,;:!?'\]]+$/, '')
  if (!link.includes('(')) link = link.replace(/\)[).,;:!?'\]]*$/, '')
  try {
    return new URL(link.replace(/^(?:https?:\/\/)?/i, 'https://'))
  }
  catch {
    return null
  }
}
