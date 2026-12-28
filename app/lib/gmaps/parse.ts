import type { LatLon, Mode, ParsedLink, ParseResult, Stop } from '../types'
import type { Token } from './data-param'
import { findToken, findTokens, parseDataParam } from './data-param'
import { guessFromFeatureId } from './feature-id'
import { decodeGeocodeEntry } from './geocode-param'

type ModeCodes = Map<string, Mode | 'unsupported'>
type ModeReading = Pick<ParsedLink, 'mode' | 'modeIssue'>

// Kode motor untuk `!3e` dan `dirflg` belum terkonfirmasi dari link asli, jadi sengaja tidak ada
// di sini. Kode yang tidak dikenal akan ditanyakan ke user, bukan ditebak.
const DATA_MODES: ModeCodes = new Map([
  ['0', 'mobil'], ['1', 'sepeda'], ['2', 'jalan'], ['3', 'unsupported'], ['4', 'unsupported'],
])
const DIRFLG_MODES: ModeCodes = new Map([
  ['d', 'mobil'], ['b', 'sepeda'], ['w', 'jalan'], ['r', 'unsupported'],
])
const TRAVEL_MODES: ModeCodes = new Map([
  ['driving', 'mobil'], ['bicycling', 'sepeda'], ['walking', 'jalan'], ['two-wheeler', 'motor'], ['transit', 'unsupported'],
])

/** Membaca link Google Maps versi panjang. Short link harus dibuka dulu lewat `/api/resolve`. */
export function parseMapsLink(url: URL): ParseResult {
  if (url.pathname.startsWith('/maps/d/')) return { ok: false, reason: 'my-maps' }

  const link = readLink(url)
  if (!link || !link.stops.some(stop => stop.name || stop.pos || stop.guess)) {
    return { ok: false, reason: 'not-directions' }
  }
  while (link.stops.length < 2) link.stops.push(toStop(''))
  return { ok: true, link }
}

function readLink(url: URL): ParsedLink | null {
  const query = url.searchParams
  if (query.has('saddr') || query.has('daddr')) return readAppLink(query)
  if (!/^\/maps\/dir(?:\/|$)/.test(url.pathname)) return null
  if (query.has('origin') || query.has('destination')) return readOfficialLink(query)
  return readBrowserLink(url.pathname)
}

/** Link dari aplikasi iPhone: `?saddr=A&daddr=B to:C&geocode=...;...;...&dirflg=w`. */
function readAppLink(query: URLSearchParams): ParsedLink {
  const names = [query.get('saddr') ?? '', ...(query.get('daddr') ?? '').split(/\s+to:/)]
  const entries = query.get('geocode')?.split(';') ?? []
  // Jumlah yang berbeda berarti pasangannya tidak bisa dipastikan, jadi lebih aman tidak dipakai.
  const positions = entries.length === names.length ? entries.map(decodeGeocodeEntry) : []
  return {
    ...readMode(query.get('dirflg')?.charAt(0), DIRFLG_MODES),
    stops: names.map((name, i) => toStop(name, parseCoordinates(name) ?? positions[i])),
    pickedAlternative: false,
    view: null,
  }
}

/** Link resmi: `/maps/dir/?api=1&origin=A&destination=B&waypoints=C|D&travelmode=walking`. */
function readOfficialLink(query: URLSearchParams): ParsedLink {
  const waypoints = query.get('waypoints')?.split('|') ?? []
  const names = [query.get('origin') ?? '', ...waypoints, query.get('destination') ?? '']
  return {
    ...readMode(query.get('travelmode'), TRAVEL_MODES),
    stops: names.map(name => toStop(name)),
    pickedAlternative: false,
    view: null,
  }
}

/** Link dari browser: `/maps/dir/A/B/@lat,lon,14z/data=!4m...`. */
function readBrowserLink(pathname: string): ParsedLink {
  const segments = pathname.replace(/^\/maps\/dir\/?/, '').split('/')
  const firstOption = segments.findIndex(segment => /^(?:@|am=|data=)/.test(segment))
  // Tanpa `@` atau `data=`, segmen kosong terakhir hanya garis miring penutup. Segmen kosong
  // lainnya adalah titik yang belum diisi, dan harus dihitung supaya urutannya cocok dengan `data=`.
  const names = firstOption >= 0
    ? segments.slice(0, firstOption)
    : segments.at(-1) === '' ? segments.slice(0, -1) : segments

  const data = segments.find(segment => segment.startsWith('data=')) ?? ''
  const directions = findToken(findToken(parseDataParam(data), 4, 'm')?.children, 4, 'm')?.children
  const waypoints = findTokens(directions, 1, 'm')

  const stops: Stop[] = []
  for (let i = 0; i < Math.max(names.length, waypoints.length); i++) {
    const waypoint = waypoints[i]?.children
    const featureId = findToken(findToken(waypoint, 1, 'm')?.children, 1, 's')?.value
    stops.push(toStop(decode(names[i] ?? ''), readPosition(findToken(waypoint, 2, 'm')), featureId && decode(featureId)))
    for (const via of findTokens(waypoint, 3, 'm')) {
      const pos = readPosition(findToken(via.children, 1, 'm'))
      if (pos) stops.push({ name: '', via: true, pos, guess: null })
    }
  }

  return {
    ...readMode(findToken(directions, 3, 'e')?.value, DATA_MODES),
    stops,
    pickedAlternative: Number(findToken(directions, 5, 'i')?.value ?? 0) > 0,
    view: parseCoordinates(segments.find(s => s.startsWith('@'))?.slice(1).split(',').slice(0, 2).join(',') ?? ''),
  }
}

function readMode(code: string | null | undefined, codes: ModeCodes): ModeReading {
  if (!code) return { mode: null, modeIssue: 'missing' }
  const mode = codes.get(code)
  if (!mode) return { mode: null, modeIssue: 'unknown' }
  return mode === 'unsupported' ? { mode: null, modeIssue: 'unsupported' } : { mode, modeIssue: null }
}

function toStop(text: string, pos?: LatLon | null, featureId?: string): Stop {
  const written = parseCoordinates(text)
  const known = pos ?? written
  return {
    name: written ? '' : text.trim(),
    via: false,
    pos: known,
    guess: !known && featureId ? guessFromFeatureId(featureId) : null,
  }
}

function readPosition(group: Token | undefined): LatLon | null {
  const lon = findToken(group?.children, 1, 'd')?.value
  const lat = findToken(group?.children, 2, 'd')?.value
  return lat && lon ? parseCoordinates(`${lat},${lon}`) : null
}

function parseCoordinates(text: string): LatLon | null {
  const match = /^\s*'?(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)'?\s*$/.exec(text)
  if (!match) return null
  const lat = Number(match[1])
  const lon = Number(match[2])
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null
}

function decode(segment: string): string {
  const spaced = segment.replaceAll('+', ' ')
  try {
    return decodeURIComponent(spaced)
  }
  catch {
    return spaced
  }
}
