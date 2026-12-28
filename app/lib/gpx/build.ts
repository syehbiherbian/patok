import type { Mode, Route, Stop } from '../types'
import { MODE_LABEL } from '../modes'
import { labelStops } from '../stops'

const TRACK_TYPE: Record<Mode, string> = {
  jalan: 'walking',
  sepeda: 'cycling',
  motor: 'motorcycling',
  mobil: 'driving',
}

/** Menulis GPX 1.1: titik utama sebagai waypoint, garis rute sebagai satu track. */
export function buildGpx(route: Route, stops: Stop[], title = titleOf(stops)): string {
  const labels = labelStops(stops)
  const name = escapeXml(`${title} (${MODE_LABEL[route.mode].toLowerCase()})`)

  const waypoints = stops.flatMap((stop, i) => stop.via || !stop.pos
    ? []
    : [`  <wpt ${coordinates(stop.pos)}><name>${escapeXml(labels[i]!)}</name></wpt>`])

  const points = route.line.map(point => point.ele === null
    ? `      <trkpt ${coordinates(point)}/>`
    : `      <trkpt ${coordinates(point)}><ele>${point.ele.toFixed(1)}</ele></trkpt>`)

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Patok" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">',
    '  <metadata>',
    `    <name>${name}</name>`,
    '    <copyright author="OpenStreetMap contributors"><license>https://opendatacommons.org/licenses/odbl/1-0/</license></copyright>',
    '  </metadata>',
    ...waypoints,
    '  <trk>',
    `    <name>${name}</name>`,
    `    <type>${TRACK_TYPE[route.mode]}</type>`,
    '    <trkseg>',
    ...points,
    '    </trkseg>',
    '  </trk>',
    '</gpx>',
    '',
  ].join('\n')
}

function titleOf(stops: Stop[]): string {
  const labels = labelStops(stops)
  return `${shorten(labels[0] ?? '')} ke ${shorten(labels.at(-1) ?? '')}`
}

/** `title` untuk rute dari gambar, yang tidak punya nama titik. */
export function gpxFileName(mode: Mode, stops: Stop[], title = ''): string {
  if (title) return `${slug(title) || 'gambar-rute'}-${mode}.gpx`
  const from = slug(stops[0]?.name ?? '') || 'titik-awal'
  const to = slug(stops.at(-1)?.name ?? '') || 'tujuan'
  return `${from}-ke-${to}-${mode}.gpx`
}

function shorten(name: string): string {
  return name.split(',')[0]!.trim()
}

function slug(name: string): string {
  return shorten(name)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '')
}

function coordinates({ lat, lon }: { lat: number, lon: number }): string {
  return `lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"`
}

function escapeXml(text: string): string {
  return text
    // XML 1.0 tidak menerima karakter kontrol, walaupun ditulis sebagai entitas.
    .replace(/\p{Cc}/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
