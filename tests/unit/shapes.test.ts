import { describe, expect, it } from 'vitest'
import { boxOf } from '~/lib/sketch/drawing'
import { metersPerUnit, TILE_UNITS } from '~/lib/sketch/plane'
import { drawShape, drawText, layText, SHAPES, writable } from '~/lib/sketch/shapes'

const TOP = 8475 * TILE_UNITS
const VIEW = { left: 1000, top: TOP, right: 5000, bottom: TOP + 3000 }

describe('bentuk siap pakai', () => {
  it.each(SHAPES.map(shape => [shape.name, shape] as const))('%s berupa satu garis tertutup di dalam layar', (name, shape) => {
    const drawing = drawShape(shape, VIEW)
    const [stroke, ...others] = drawing.strokes
    expect(others).toEqual([])
    expect(drawing).toMatchObject({ name, isLoop: true })
    expect(stroke![0]).toEqual(stroke!.at(-1))
    expect(stroke!.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))).toBe(true)
    const { left, top, right, bottom } = boxOf(drawing.strokes)
    expect(left).toBeGreaterThanOrEqual(VIEW.left)
    expect(right).toBeLessThanOrEqual(VIEW.right)
    expect(Math.max((right - left) / 4000, (bottom - top) / 3000)).toBeCloseTo(0.92)
  })
})

describe('tulisan', () => {
  it('huruf kecil sama dengan huruf besar', () => {
    expect(layText('halo')).toEqual(layText('HALO'))
  })

  it('tiap huruf satu goresan, berurutan dari kiri ke kanan', () => {
    const { strokes, name, isLoop } = drawText('Halo 7', VIEW)
    expect(strokes).toHaveLength(5)
    expect({ name, isLoop }).toEqual({ name: 'HALO 7', isLoop: false })
    const boxes = strokes.map(stroke => boxOf([stroke]))
    boxes.slice(1).forEach((box, i) => expect(box.left).toBeGreaterThan(boxes[i]!.right))
  })

  it('semua huruf dan angka punya bentuk', () => {
    expect(writable('abcdefghijklmnopqrstuvwxyz0123456789♥')).toHaveLength(37)
    expect(writable('a-b_ç?')).toBe('AB')
  })

  it('tulisan panjang boleh keluar layar daripada hurufnya tidak terbaca', () => {
    const { strokes } = drawText('SEMANGAT', { ...VIEW, right: 2500 })
    const { left, top, right, bottom } = boxOf(strokes)
    expect((bottom - top) * metersPerUnit(top)).toBeCloseTo(700, 0)
    expect(right - left).toBeGreaterThan(1500)
  })
})
