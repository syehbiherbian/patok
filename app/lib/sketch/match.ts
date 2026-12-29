import type { Guide } from './guide'
import type { Point } from './plane'
import type { RoadGraph } from './road-graph'

/** Semua dalam satuan bidang peta. */
export interface Tuning {
  /** Simpangan yang membuat satu meter jalan terasa dua kali lebih panjang. */
  tolerance: number
  /** Biaya satu belokan siku dan satu putar balik. */
  turn: number
  uTurn: number
  /** Jalur lain masih dipertimbangkan selama biayanya tidak lebih dari ini di atas jalur terbaik. */
  slack: number
}

export interface Step {
  arc: number
  /** Titik gambar yang sedang ditelusuri saat potongan jalan ini dimasuki. */
  at: number
}

/** Jalan yang totalnya lebih pendek dari ini biasanya jalan dalam kompleks yang tidak tersambung ke mana-mana. Dalam satuan petak. */
const MIN_REACH = 2500
/** Simpangan di atas tiga kali toleransi dihitung lurus, bukan kuadrat, supaya daerah yang jarang jalannya masih bisa dilewati. */
const FAR = 9
const BUCKETS = 512
const TURN_STEPS = 64
/** Rutenya boleh mulai atau berakhir di mana saja. */
const ANY = -1

// Memilih tempat berangkat. Jaraknya dalam satuan petak, sekitar 0,6 meter di zoom 14.
/** Dari petak yang lebih kasar cukup satu. Selisihnya tidak terlihat di gambar puluhan kilometer. */
const STARTS = { fine: 3, coarse: 1 }
/**
 * Pilihan berikutnya paling jauh sekian lebih jauh dari yang terdekat. Jalan yang tidak bisa dipakai
 * untuk pergi lalu pulang juga dianggap sejauh ini lebih jauh.
 */
const FARTHER = 250
/** Jalan yang berlawanan arah dengan gambarnya dianggap sejauh ini lebih jauh. */
const WRONG_WAY = 70
/** Jalan tol hanya dipakai kalau tidak ada jalan lain, karena tidak ada tempat yang pintunya di sana. */
const MOTORWAY = 3000
/** Dua potongan sejajar yang garisnya lebih rapat dari ini ada di jalan yang sama. */
const STREET_WIDTH = 8

/** Biaya belokan menurut kosinus sudutnya: gratis sampai 35 derajat, lalu naik sampai 135 derajat. */
const TURN_SHARE = Float64Array.from({ length: TURN_STEPS + 1 }, (_, i) => {
  const angle = Math.acos(i / TURN_STEPS * 2 - 1)
  return angle < 0.6 ? 0 : Math.min(angle / (Math.PI / 2), 1.5)
})

/**
 * Mencari jalur di jaringan jalan yang bentuknya paling mirip dengan gambar. Gambar dan rute ditelusuri
 * bersamaan (dynamic time warping): di tiap titik gambar, tiap potongan jalan yang masih masuk akal
 * menyimpan biaya termurah untuk sampai ke sana.
 */
export class Matcher {
  private readonly graph: RoadGraph
  private total = new Float64Array(0)
  private trail = new Int32Array(0)
  /** Titik gambar terakhir saat potongan ini masih dipertimbangkan. */
  private seen = new Int32Array(0)
  private active = new Int32Array(0)
  private isUsable = new Uint8Array(0)
  private usableVersion = -1

  /** Antrean berurut biaya: tiap keranjang berisi potongan yang biayanya berdekatan. */
  private readonly bucketFirst = new Int32Array(BUCKETS)
  private bucketNext = new Int32Array(0)
  private bucketPrevious = new Int32Array(0)
  /** Keranjang tempat potongan ini menunggu, atau -1. */
  private bucketOf = new Int32Array(0)

  /** Jejak: potongan yang dilewati, jejak sebelumnya, dan titik gambarnya saat itu. */
  private stepArc = new Int32Array(1 << 16)
  private stepFrom = new Int32Array(1 << 16)
  private stepAt = new Int32Array(1 << 16)

  constructor(graph: RoadGraph) {
    this.graph = graph
  }

  /**
   * Jalur termurah dari awal sampai akhir gambar, dari potongan jalan `start` kalau disebutkan. Kalau
   * `limits` diisi, jalur yang di sebuah titik sudah lebih mahal dari batas itu tidak diteruskan.
   */
  open(guide: Guide, tuning: Tuning, limits: Float64Array | null = null, start = ANY): Step[] | null {
    return this.run(guide, tuning, start, ANY, limits)
  }

  /** Jalur yang berangkat dan pulang di potongan jalan yang sama. null kalau tidak bisa kembali. */
  loop(guide: Guide, tuning: Tuning, anchor: number, limits: Float64Array | null = null): Step[] | null {
    return this.run(guide, tuning, anchor, anchor, limits)
  }

  /**
   * Potongan jalan tempat rutenya bisa berangkat dari titik ini, dari yang paling dekat. Yang searah
   * dengan `ahead` didahulukan. Pilihan berikutnya selalu di jalan lain.
   */
  startsNear({ x, y }: Point, ahead: Point = { x, y }): number[] {
    this.prepare()
    const { graph } = this
    const { headX, headY, outX, outY, arcCount, scale } = graph
    const [aheadX, aheadY] = [ahead.x - x, ahead.y - y]
    const length = Math.hypot(aheadX, aheadY) || 1
    const scores = new Float64Array(arcCount)
    for (let arc = 0; arc < arcCount; arc++) {
      const facing = (outX[arc]! * aheadX + outY[arc]! * aheadY) / length
      scores[arc] = this.isUsable[arc]
        ? Math.hypot(headX[arc]! - x, headY[arc]! - y) / scale + (1 - facing) / 2 * WRONG_WAY + (graph.isMotorway(arc) ? MOTORWAY : 0)
        : Infinity
    }
    const isSameStreet = (arc: number, other: number) =>
      Math.abs(outX[arc]! * outX[other]! + outY[arc]! * outY[other]!) > 0.9
      && Math.abs((headX[arc]! - headX[other]!) * outY[other]! - (headY[arc]! - headY[other]!) * outX[other]!) < STREET_WIDTH * scale
    const starts: number[] = []
    const inPocket = new Set<number>()
    let limit = Infinity
    while (starts.length < (scale > 1 ? STARTS.coarse : STARTS.fine)) {
      let best = -1
      let low = limit
      for (let arc = 0; arc < arcCount; arc++) {
        if (scores[arc]! >= low || starts.some(other => isSameStreet(arc, other))) continue
        best = arc
        low = scores[arc]!
      }
      if (best < 0) break
      const pocket = inPocket.has(best) ? [] : graph.pocketOf(best)
      for (const arc of pocket) {
        if (!inPocket.has(arc)) scores[arc]! += FARTHER
        inPocket.add(arc)
      }
      if (pocket.length > 0) continue
      if (starts.length === 0) limit = low + FARTHER
      starts.push(best)
    }
    return starts
  }

  private prepare() {
    const { graph } = this
    const size = graph.head.length
    if (this.total.length < size) {
      this.total = new Float64Array(size)
      this.trail = new Int32Array(size)
      this.seen = new Int32Array(size)
      this.active = new Int32Array(size)
      this.isUsable = new Uint8Array(size)
      this.bucketNext = new Int32Array(size)
      this.bucketPrevious = new Int32Array(size)
      this.bucketOf = new Int32Array(size).fill(-1)
      this.usableVersion = -1
    }
    if (this.usableVersion !== graph.version) {
      for (let arc = 0; arc < graph.arcCount; arc++) this.isUsable[arc] = graph.reach(graph.head[arc]!) >= MIN_REACH * graph.scale ? 1 : 0
      this.usableVersion = graph.version
    }
  }

  private run({ points, weights }: Guide, { tolerance, slack, turn, uTurn }: Tuning, start: number, end: number, limits: Float64Array | null): Step[] | null {
    this.prepare()
    const { head, firstOut, nextOut, twin, length, cost, headX, headY, inX, inY, outX, outY, arcCount } = this.graph
    const { total, trail, seen, isUsable, bucketFirst, bucketNext, bucketPrevious, bucketOf } = this
    let { active } = this
    const count = points.length / 2
    const scale = 1 / (tolerance * tolerance)
    const perBucket = BUCKETS / slack
    let activeCount = 0
    let steps = 0
    seen.fill(-1)
    bucketFirst.fill(-1)

    const addStep = (arc: number, from: number, at: number) => {
      if (steps === this.stepArc.length) {
        this.stepArc = double(this.stepArc)
        this.stepFrom = double(this.stepFrom)
        this.stepAt = double(this.stepAt)
      }
      this.stepArc[steps] = arc
      this.stepFrom[steps] = from
      this.stepAt[steps] = at
      return steps++
    }
    const strayed = (arc: number, x: number, y: number) => {
      const dx = headX[arc]! - x
      const dy = headY[arc]! - y
      const squared = (dx * dx + dy * dy) * scale
      return squared <= FAR ? squared : 6 * Math.sqrt(squared) - FAR
    }

    if (start !== ANY) {
      total[start] = 0
      trail[start] = addStep(start, -1, 0)
      active[activeCount++] = start
    }
    else {
      let low = Infinity
      for (let arc = 0; arc < arcCount; arc++) {
        if (!isUsable[arc]) continue
        const price = strayed(arc, points[0]!, points[1]!) * tolerance / 2
        if (price > low + slack) continue
        if (price < low) low = price
        total[arc] = price
        active[activeCount++] = arc
      }
      let kept = 0
      for (let k = 0; k < activeCount; k++) {
        const arc = active[k]!
        if (total[arc]! > low + slack) continue
        trail[arc] = addStep(arc, -1, 0)
        active[kept++] = arc
      }
      activeCount = kept
    }

    for (let i = 1; i < count; i++) {
      const x = points[i * 2]!
      const y = points[i * 2 + 1]!
      const weight = weights[i]! / 2
      const advance = Math.hypot(x - points[i * 2 - 2]!, y - points[i * 2 - 1]!) * weight

      // Gambarnya maju satu langkah sementara rutenya diam di tempat.
      let low = Infinity
      for (let k = 0; k < activeCount; k++) {
        const arc = active[k]!
        const price = total[arc]! + advance * strayed(arc, x, y)
        total[arc] = price
        if (price < low) low = price
      }
      const limit = limits === null ? low + slack : limits[i]!
      const top = BUCKETS - 1
      const scaleBucket = limits === null ? perBucket : BUCKETS / Math.max(limit - low, 1)
      for (let k = 0; k < activeCount; k++) {
        const arc = active[k]!
        const price = total[arc]!
        if (price > limit) continue
        seen[arc] = i
        const bucket = Math.min(top, ((price - low) * scaleBucket) | 0)
        const first = bucketFirst[bucket]!
        bucketFirst[bucket] = arc
        bucketNext[arc] = first
        bucketPrevious[arc] = -1
        if (first >= 0) bucketPrevious[first] = arc
        bucketOf[arc] = bucket
      }

      // Lalu rutenya maju selama itu lebih murah, mulai dari yang paling murah.
      activeCount = 0
      for (let bucket = 0; bucket < BUCKETS; bucket++) {
        for (let arc = bucketFirst[bucket]!; arc >= 0; arc = bucketFirst[bucket]!) {
          const following = bucketNext[arc]!
          bucketFirst[bucket] = following
          if (following >= 0) bucketPrevious[following] = -1
          // -2 berarti sudah masuk daftar. Bisa diproses lagi kalau ternyata ada jalan yang lebih murah.
          bucketOf[arc] = -2
          active[activeCount++] = arc
          const here = total[arc]!
          const back = twin[arc]!
          for (let to = firstOut[head[arc]!]!; to >= 0; to = nextOut[to]!) {
            let price = here + cost[to]!
            if (to === back) price += uTurn
            else price += turn * TURN_SHARE[((outX[arc]! * inX[to]! + outY[arc]! * inY[to]! + 1) * (TURN_STEPS / 2) + 0.5) | 0]!
            if (price > limit) continue
            const isKnown = seen[to] === i
            if (isKnown && price >= total[to]!) continue
            price += length[to]! * weight * strayed(to, x, y)
            if (price > limit || (isKnown && price >= total[to]!)) continue
            if (isKnown) {
              const waiting = bucketOf[to]!
              if (waiting === -2) continue
              const before = bucketPrevious[to]!
              const after = bucketNext[to]!
              if (before >= 0) bucketNext[before] = after
              else bucketFirst[waiting] = after
              if (after >= 0) bucketPrevious[after] = before
            }
            total[to] = price
            trail[to] = addStep(to, trail[arc]!, i)
            seen[to] = i
            const slot = Math.max(bucket, Math.min(top, ((price - low) * scaleBucket) | 0))
            const first = bucketFirst[slot]!
            bucketFirst[slot] = to
            bucketNext[to] = first
            bucketPrevious[to] = -1
            if (first >= 0) bucketPrevious[first] = to
            bucketOf[to] = slot
          }
        }
      }
      if (activeCount === 0) return null
    }

    let best = -1
    if (end !== ANY) {
      if (seen[end] === count - 1) best = end
    }
    else {
      let low = Infinity
      for (let k = 0; k < activeCount; k++) {
        const arc = active[k]!
        const price = total[arc]! + strayed(arc, points[count * 2 - 2]!, points[count * 2 - 1]!) * tolerance / 2
        if (price < low) {
          low = price
          best = arc
        }
      }
    }
    if (best < 0) return null
    const path: Step[] = []
    for (let step = trail[best]!; step >= 0; step = this.stepFrom[step]!) path.push({ arc: this.stepArc[step]!, at: this.stepAt[step]! })
    return path.reverse()
  }

  /**
   * Biaya jalur yang sudah diketahui di tiap titik gambar, kalau ditelusuri dengan pasangan terbaiknya.
   * Dipakai sebagai batas: jalur lain yang jauh lebih mahal dari ini tidak perlu dilanjutkan.
   */
  prices({ points, weights }: Guide, { tolerance, turn, uTurn }: Tuning, arcs: number[]): Float64Array {
    const { twin, length, cost, headX, headY, inX, inY, outX, outY } = this.graph
    const count = points.length / 2
    const size = arcs.length
    const scale = 1 / (tolerance * tolerance)
    const strayed = (arc: number, i: number) => {
      const dx = headX[arc]! - points[i * 2]!
      const dy = headY[arc]! - points[i * 2 + 1]!
      const squared = (dx * dx + dy * dy) * scale
      return squared <= FAR ? squared : 6 * Math.sqrt(squared) - FAR
    }
    const fixed = Float64Array.from(arcs, (arc, k) => {
      if (k === 0) return 0
      const from = arcs[k - 1]!
      if (twin[from] === arc) return cost[arc]! + uTurn
      return cost[arc]! + turn * TURN_SHARE[((outX[from]! * inX[arc]! + outY[from]! * inY[arc]! + 1) * (TURN_STEPS / 2) + 0.5) | 0]!
    })
    const total = new Float64Array(size).fill(Infinity)
    total[0] = strayed(arcs[0]!, 0) * tolerance / 2
    const history = new Float64Array(size * count)
    const moved = new Uint8Array(size * count)
    history.set(total, 0)
    for (let i = 1; i < count; i++) {
      const weight = weights[i]! / 2
      const advance = Math.hypot(points[i * 2]! - points[i * 2 - 2]!, points[i * 2 + 1]! - points[i * 2 - 1]!) * weight
      for (let k = 0; k < size; k++) {
        const arc = arcs[k]!
        const gap = strayed(arc, i)
        let price = total[k]! + advance * gap
        if (k > 0) {
          const other = total[k - 1]! + fixed[k]! + length[arc]! * weight * gap
          if (other < price) {
            price = other
            moved[i * size + k] = 1
          }
        }
        total[k] = price
      }
      history.set(total, i * size)
    }
    const limits = new Float64Array(count)
    let k = size - 1
    for (let i = count - 1; i >= 0; i--) {
      limits[i] = history[i * size + k]!
      while (moved[i * size + k]) k--
    }
    return limits
  }
}

function double(array: Int32Array<ArrayBuffer>) {
  const bigger = new Int32Array(array.length * 2)
  bigger.set(array)
  return bigger
}
