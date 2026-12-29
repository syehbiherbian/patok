import type { Mode } from '../types'
import type { Drawing, Placement } from './drawing'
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
  /** Seberapa jauh dari posisi sekarang yang ikut dicari, dibanding ukuran gambarnya. 0 berarti hanya mengepaskan jaraknya. */
  reach: number
}

/** Satu posisi beserta rutenya di sana. */
export interface Spot extends Placement {
  snap: Snap
}

/** `replaced` berarti gambarnya sudah diubah lagi sebelum pencariannya selesai. */
export type SpotsAnswer = { ok: true, spots: Spot[] } | Failure | { ok: false, reason: 'replaced' }

export type Ask = { type: 'snap', ask: SnapAsk } | { type: 'spots', ask: SpotsAsk }

/** Dipanggil selama pencariannya masih berjalan, tiap kali ada posisi yang jelas lebih baik. */
export type OnBetter = (spot: Spot) => void

/** Mengubah percakapan dengan worker jadi fungsi biasa. */
export function createSketchClient(worker: Worker) {
  let count = 0
  const waiting = new Map<number, { resolve: (answer: never) => void, onBetter?: OnBetter }>()
  worker.onmessage = ({ data }: MessageEvent<{ id: number, better?: Spot, answer: never }>) => {
    const asker = waiting.get(data.id)
    if (data.better) return asker?.onBetter?.(data.better)
    asker?.resolve(data.answer)
    waiting.delete(data.id)
  }
  const send = <T>(message: Ask, onBetter?: OnBetter) => new Promise<T>((resolve) => {
    const id = ++count
    waiting.set(id, { resolve, onBetter })
    worker.postMessage({ id, ...message })
  })
  return {
    snap: (ask: SnapAsk) => send<SnapAnswer>({ type: 'snap', ask }),
    findSpots: (ask: SpotsAsk, onBetter?: OnBetter) => send<SpotsAnswer>({ type: 'spots', ask }, onBetter),
  }
}
