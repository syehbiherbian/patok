import type { Mode } from '../types'
import type { Drawing, Move } from './drawing'
import type { Point } from './plane'
import type { Snap } from './snap'

export interface SnapAsk {
  mode: Mode
  drawing: Drawing
  /** Gambarnya sedang digeser, jadi rute sebelumnya bisa dipakai sebagai patokan. */
  isMoving: boolean
  /** Tempat yang ternyata tidak boleh dilewati menurut server rute. Dihindari sejak permintaan ini. */
  avoid?: Point[]
}

type Failure = { ok: false, reason: 'no-roads' | 'too-big' | 'offline' }
export type SnapAnswer = { ok: true } & Snap | Failure

export interface SpotsAsk {
  mode: Mode
  drawing: Drawing
  /** Seberapa jauh dari posisi sekarang yang ikut dicari, dibanding ukuran gambarnya. */
  reach: number
}

/** Posisi lain untuk gambar yang sama, beserta rutenya di sana. */
export interface Spot {
  move: Move
  snap: Snap
  /** Titik di jalan tempat rutenya berangkat, kalau posisinya dicari dari tempat mulai yang dipilih user. */
  start?: Point
}

/** `replaced` berarti gambarnya sudah diubah lagi sebelum pencariannya selesai. */
export type SpotsAnswer = { ok: true, spots: Spot[] } | Failure | { ok: false, reason: 'replaced' }

export type Ask = { type: 'snap', ask: SnapAsk } | { type: 'spots', ask: SpotsAsk }

/** Mengubah percakapan dengan worker jadi fungsi biasa. */
export function createSketchClient(worker: Worker) {
  let count = 0
  const waiting = new Map<number, (answer: never) => void>()
  worker.onmessage = ({ data }: MessageEvent<{ id: number, answer: never }>) => {
    waiting.get(data.id)?.(data.answer)
    waiting.delete(data.id)
  }
  const send = <T>(message: Ask) => new Promise<T>((resolve) => {
    const id = ++count
    waiting.set(id, resolve)
    worker.postMessage({ id, ...message })
  })
  return {
    snap: (ask: SnapAsk) => send<SnapAnswer>({ type: 'snap', ask }),
    findSpots: (ask: SpotsAsk) => send<SpotsAnswer>({ type: 'spots', ask }),
  }
}
