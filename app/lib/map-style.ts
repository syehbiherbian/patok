import type { ExpressionSpecification, FilterSpecification, StyleSpecification } from 'maplibre-gl'

const TILES = 'https://tiles.openfreemap.org'

export const INK = '#0a0a0a'
const LAND = '#fffbf0'
const GREEN = '#def3cf'
const WATER = '#c4e8f7'
const BUILDING = '#f4ecd8'
const ROAD_EDGE = '#d9ceb4'
const SMALL_ROAD_EDGE = '#ece3cd'
const RAIL = '#b9ae95'

/** Lebar jalan di zoom 8, 14, dan 18. Kelas yang tidak ada di sini tidak digambar sebagai jalan. */
const ROADS: Record<string, [number, number, number]> = {
  service: [0, 0.8, 7],
  minor: [0, 2.2, 13],
  tertiary: [0, 3.6, 17],
  secondary: [0.4, 4.8, 20],
  primary: [0.9, 5.8, 24],
  trunk: [1.3, 6.4, 26],
  motorway: [1.6, 7, 28],
}
const ROAD_CLASSES = Object.keys(ROADS)

/** `edge` adalah tebal tepi di kiri dan kanan jalan. */
function roadWidth(edge: number): ExpressionSpecification {
  const at = (stop: 0 | 1 | 2) => [
    'match',
    ['get', 'class'],
    ...ROAD_CLASSES.flatMap((name) => {
      const width = ROADS[name]![stop]
      return [name, width && width + edge * 2]
    }),
    0,
  ]
  return ['interpolate', ['exponential', 1.5], ['zoom'], 8, at(0), 14, at(1), 18, at(2)] as unknown as ExpressionSpecification
}

const isRoad: FilterSpecification = ['match', ['get', 'class'], ROAD_CLASSES, true, false]
const biggerOnTop: ExpressionSpecification = [
  'match',
  ['get', 'class'],
  ...ROAD_CLASSES.flatMap((name, i) => [name, i]),
  0,
] as unknown as ExpressionSpecification

const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:id'], ['get', 'name:latin'], ['get', 'name']]
const halo = { 'text-halo-color': LAND, 'text-halo-width': 1.6 }

const NOTHING = { type: 'FeatureCollection' as const, features: [] }

/**
 * Peta dasar berwarna datar, supaya garis rute jadi elemen paling menonjol. Layer rutenya sudah ada
 * di sini dalam keadaan kosong, di bawah nama jalan dan tempat.
 */
export function mapStyle(): StyleSpecification {
  return {
    version: 8,
    glyphs: `${TILES}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      base: { type: 'vector', url: `${TILES}/planet` },
      // `lineMetrics` untuk menggambar garisnya sedikit demi sedikit.
      route: { type: 'geojson', data: NOTHING, lineMetrics: true },
      draft: { type: 'geojson', data: NOTHING },
    },
    layers: [
      { 'id': 'land', 'type': 'background', 'paint': { 'background-color': LAND } },
      {
        'id': 'green',
        'type': 'fill',
        'source': 'base',
        'source-layer': 'landcover',
        'filter': ['match', ['get', 'class'], ['wood', 'grass', 'wetland'], true, false],
        'paint': { 'fill-color': GREEN },
      },
      { 'id': 'park', 'type': 'fill', 'source': 'base', 'source-layer': 'park', 'paint': { 'fill-color': GREEN } },
      { 'id': 'water', 'type': 'fill', 'source': 'base', 'source-layer': 'water', 'paint': { 'fill-color': WATER } },
      {
        'id': 'river',
        'type': 'line',
        'source': 'base',
        'source-layer': 'waterway',
        'filter': ['!=', ['get', 'brunnel'], 'tunnel'],
        'paint': { 'line-color': WATER, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.6, 14, 2, 18, 7] },
      },
      {
        'id': 'building',
        'type': 'fill',
        'source': 'base',
        'source-layer': 'building',
        'minzoom': 14,
        'paint': { 'fill-color': BUILDING, 'fill-outline-color': '#d9cba8' },
      },
      {
        'id': 'border',
        'type': 'line',
        'source': 'base',
        'source-layer': 'boundary',
        'filter': ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]],
        'paint': { 'line-color': INK, 'line-opacity': 0.35, 'line-dasharray': [4, 3] },
      },
      {
        'id': 'rail',
        'type': 'line',
        'source': 'base',
        'source-layer': 'transportation',
        'minzoom': 11,
        'filter': ['match', ['get', 'class'], ['rail', 'transit'], true, false],
        'paint': { 'line-color': RAIL, 'line-width': 2, 'line-dasharray': [1, 1.5] },
      },
      {
        'id': 'path',
        'type': 'line',
        'source': 'base',
        'source-layer': 'transportation',
        'minzoom': 14,
        'filter': ['match', ['get', 'class'], ['path', 'track'], true, false],
        'paint': {
          'line-color': INK,
          'line-opacity': 0.55,
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.7, 18, 2],
          'line-dasharray': [3, 2],
        },
      },
      {
        'id': 'road-edge',
        'type': 'line',
        'source': 'base',
        'source-layer': 'transportation',
        'filter': isRoad,
        'layout': { 'line-cap': 'butt', 'line-join': 'round', 'line-sort-key': biggerOnTop },
        'paint': {
          // Di kota yang padat, tepi jalan kecil terlihat seperti jaring kalau dilihat dari jauh.
          'line-color': [
            'interpolate',
            ['linear'],
            ['zoom'],
            13,
            ['match', ['get', 'class'], ['minor', 'service'], SMALL_ROAD_EDGE, ROAD_EDGE],
            15.5,
            ROAD_EDGE,
          ],
          'line-width': roadWidth(1.1),
        },
      },
      {
        'id': 'road',
        'type': 'line',
        'source': 'base',
        'source-layer': 'transportation',
        'filter': isRoad,
        'layout': { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': biggerOnTop },
        'paint': { 'line-color': '#ffffff', 'line-width': roadWidth(0) },
      },
      {
        id: 'route-edge',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': INK, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 8, 14, 12, 18, 18] },
      },
      {
        id: 'route',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4, 14, 6.5, 18, 11] },
      },
      {
        // Lebih lebar dari garis yang terlihat, supaya mudah dipegang dengan jari.
        id: 'route-grip',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': INK, 'line-opacity': 0, 'line-width': 32 },
      },
      {
        id: 'draft',
        type: 'line',
        source: 'draft',
        paint: { 'line-color': INK, 'line-width': 3, 'line-dasharray': [2, 1.5] },
      },
      {
        'id': 'road-name',
        'type': 'symbol',
        'source': 'base',
        'source-layer': 'transportation_name',
        'minzoom': 13,
        'layout': {
          'symbol-placement': 'line',
          'text-field': NAME,
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 18, 15],
        },
        'paint': { 'text-color': '#3b3b3b', ...halo },
      },
      {
        'id': 'poi-name',
        'type': 'symbol',
        'source': 'base',
        'source-layer': 'poi',
        'minzoom': 15,
        'filter': ['<=', ['get', 'rank'], ['step', ['zoom'], 6, 16, 14, 17, 40]],
        'layout': {
          'text-field': NAME,
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
          'text-max-width': 8,
          'text-padding': 6,
        },
        'paint': { 'text-color': '#5a4a1c', ...halo },
      },
      {
        'id': 'place-name',
        'type': 'symbol',
        'source': 'base',
        'source-layer': 'place',
        'filter': ['match', ['get', 'class'], ['city', 'town', 'village', 'suburb', 'quarter', 'neighbourhood'], true, false],
        'layout': {
          'text-field': NAME,
          'text-font': ['Noto Sans Bold'],
          'text-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            6,
            ['match', ['get', 'class'], ['city', 'town'], 13, 0],
            11,
            ['match', ['get', 'class'], 'city', 20, 'town', 16, 11],
            15,
            ['match', ['get', 'class'], 'city', 24, 'town', 18, 13],
          ],
          'text-max-width': 7,
          'symbol-sort-key': ['get', 'rank'],
        },
        'paint': { 'text-color': INK, ...halo },
      },
    ],
  }
}
