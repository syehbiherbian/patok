import type { Ref } from 'vue'
import type { Mode } from '~/lib/types'
import type { SnapAsk, SpotsAsk } from '~/lib/sketch/client'
import { createBoard } from '~/lib/sketch/board'
import { createSketchClient } from '~/lib/sketch/client'
import SketchWorker from '~/lib/sketch/worker?worker'

/** Worker-nya baru dibuat saat pertama kali menggambar, supaya halaman awal tetap ringan. */
let client: ReturnType<typeof createSketchClient> | undefined
const worker = () => client ??= createSketchClient(new SketchWorker())

export const snapInWorker = (ask: SnapAsk) => worker().snap(ask)

const FLIGHT_MS = 550

/** Menjalankan `step` tiap frame dengan nilai yang bergerak halus dari 0 ke 1. */
function animate(step: (share: number) => void) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const start = performance.now()
    const frame = (now: number) => {
      const share = Math.min(1, Math.max(0, (now - start) / FLIGHT_MS))
      if (share === 1) return resolve()
      step(share < 0.5 ? 4 * share ** 3 : 1 - (2 - 2 * share) ** 3 / 2)
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
}

export const useBoard = (mode: Readonly<Ref<Mode | null>>) => createBoard(mode, {
  snap: snapInWorker,
  findSpots: (ask: SpotsAsk) => worker().findSpots(ask),
  animate,
})
