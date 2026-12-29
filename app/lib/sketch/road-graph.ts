import type { Mode } from '../types'
import type { Road } from './roads'
import { TILE_UNITS, TILE_ZOOM, tileScale } from './plane'
import { levelOf, MOTORWAY_RELUCTANCE, oneWay, reluctance } from './roads'

// Semuanya dalam satuan petak, jadi di petak yang lebih kasar jaraknya ikut lebih jauh.
/** Panjang satu potongan jalan. Sekitar 20 meter di zoom 14. */
const PIECE = 34
/** Titik yang lebih dekat dari ini dianggap satu persimpangan. Sekitar satu meter, sebesar pembulatan petak. */
const JOIN = 1.6
/** Di petak yang lebih kasar garisnya disederhanakan, jadi ujung jalan bisa sedikit lepas dari jalan yang ditemuinya. */
const JOIN_COARSE = 2.5
/** Di perbatasan petak, jalan yang sama bisa bergeser sedikit lebih jauh karena dipotong dua kali. */
const JOIN_BORDER = 4
const CELL = 64
const CELLS = TILE_UNITS / CELL
/** Jumlah potongan paling banyak di satu kantong, sekitar 12 km. */
const POCKET = 600

/**
 * Jaringan jalan untuk satu mode, dibangun petak demi petak. Tiap jalan dipecah jadi potongan pendek
 * berarah. Isinya larik angka biasa supaya pencocokan cukup cepat untuk mengikuti jari.
 *
 * Petak yang lebih kasar dari zoom 14 hanya memuat jalan yang cukup besar. Jalan buntunya dibuang,
 * karena rute sejauh itu tidak mungkin masuk ke sana. Koordinatnya tetap di bidang yang sama.
 */
export class RoadGraph {
  readonly mode: Mode
  readonly zoom: number
  /** Satu satuan petaknya dalam satuan bidang. */
  readonly scale: number
  /** Bertambah tiap ada petak baru. */
  version = 0

  nodeCount = 0
  /** Potongan pertama yang keluar dari simpul ini, lalu diteruskan `nextOut`. -1 berarti habis. */
  firstOut = new Int32Array(1024)
  /** Sama, untuk potongan yang masuk ke simpul ini. */
  private firstIn = new Int32Array(1024)
  /** Kelompok jalan yang saling tersambung, disimpan sebagai pohon (union-find). */
  private readonly group: number[] = []
  /** Panjang seluruh jalan di kelompoknya. Hanya benar di akar pohonnya. */
  private readonly groupLength: number[] = []

  arcCount = 0
  tail = new Int32Array(1024)
  head = new Int32Array(1024)
  nextOut = new Int32Array(1024)
  private nextIn = new Int32Array(1024)
  /** Potongan yang sama ke arah sebaliknya, atau -1 kalau satu arah. */
  twin = new Int32Array(1024)
  length = new Float64Array(1024)
  /** Panjang dikali keengganan mode ini. */
  cost = new Float64Array(1024)
  headX = new Float64Array(1024)
  headY = new Float64Array(1024)
  /** Arah saat masuk dan keluar potongan, panjangnya satu. */
  inX = new Float32Array(1024)
  inY = new Float32Array(1024)
  outX = new Float32Array(1024)
  outY = new Float32Array(1024)
  private shapeStart = new Int32Array(1024)
  /** Jumlah titik bentuknya. Negatif berarti dibaca terbalik. */
  private shapeCount = new Int32Array(1024)
  private shape = new Float64Array(4096)
  private shapeLength = 0

  private readonly tiles = new Set<string>()
  private readonly border = new Map<string, number[]>()

  constructor(mode: Mode, zoom = TILE_ZOOM) {
    this.mode = mode
    this.zoom = zoom
    this.scale = tileScale(zoom)
  }

  get tileCount() {
    return this.tiles.size
  }

  hasTile(x: number, y: number) {
    return this.tiles.has(`${x}/${y}`)
  }

  addTile(tileX: number, tileY: number, roads: Road[]) {
    if (this.hasTile(tileX, tileY)) return
    this.tiles.add(`${tileX}/${tileY}`)
    this.version++
    const isCoarse = this.zoom < TILE_ZOOM
    const net = joinRoads(roads, this.mode, isCoarse ? JOIN_COARSE : JOIN)
    if (isCoarse) dropDeadEnds(net)
    const known = new Int32Array(net.x.length).fill(-1)
    const [left, top] = [tileX * TILE_UNITS, tileY * TILE_UNITS]
    const nodeOf = (raw: number) => {
      if (known[raw]! < 0) known[raw] = this.placeNode(left, top, net.x[raw]!, net.y[raw]!)
      return known[raw]!
    }
    for (const chain of chains(net)) this.addChain(net, chain, left, top, nodeOf)
  }

  /** Bentuk satu potongan, ditambahkan ke `out` sebagai pasangan x, y. Titik pertamanya bisa dilewati. */
  shapeOf(arc: number, out: number[], skipFirst: boolean) {
    const count = this.shapeCount[arc]!
    const start = this.shapeStart[arc]!
    const size = Math.abs(count)
    for (let i = skipFirst ? 1 : 0; i < size; i++) {
      const at = start + (count < 0 ? size - 1 - i : i) * 2
      out.push(this.shape[at]!, this.shape[at + 1]!)
    }
  }

  /** Panjang seluruh jalan yang tersambung dengan simpul ini. Yang pendek biasanya jalan dalam kompleks. */
  reach(node: number) {
    return this.groupLength[this.rootOf(node)]!
  }

  /**
   * Kantong adalah sekumpulan jalan yang hanya bisa ditinggalkan atau hanya bisa dimasuki, misalnya
   * jalan di dalam taman yang gerbangnya searah. Isinya semua potongan yang senasib dengan potongan
   * ini, atau kosong kalau dari sini bisa pergi jauh lalu kembali.
   */
  pocketOf(arc: number): number[] {
    const { tail, head, firstIn, nextIn, firstOut, nextOut } = this
    for (const [node, first, next] of [[tail, firstIn, nextIn], [head, firstOut, nextOut]] as const) {
      const found = new Set([arc])
      // Yang baru ditambahkan ikut dikunjungi.
      for (const at of found) {
        if (found.size > POCKET) break
        for (let near = first[node[at]!]!; near >= 0; near = next[near]!) found.add(near)
      }
      if (found.size <= POCKET) return [...found]
    }
    return []
  }

  /** Jenis jalannya tidak disimpan, tapi untuk kendaraan hanya jalan tol yang keengganannya sebesar ini. */
  isMotorway(arc: number) {
    return (this.mode === 'mobil' || this.mode === 'motor') && Math.abs(this.cost[arc]! / this.length[arc]! - MOTORWAY_RELUCTANCE) < 1e-6
  }

  private rootOf(node: number) {
    const { group } = this
    let root = node
    while (group[root] !== root) root = group[root]!
    while (group[node] !== root) {
      const next = group[node]!
      group[node] = root
      node = next
    }
    return root
  }

  private placeNode(left: number, top: number, x: number, y: number) {
    const worldX = left + x
    const worldY = top + y
    const onSide = x === 0 || x === TILE_UNITS
    if (!onSide && y !== 0 && y !== TILE_UNITS) return this.addNode()
    // Simpul di tepi petak dicari pasangannya di petak sebelah.
    const line = onSide ? `x${worldX}` : `y${worldY}`
    const along = onSide ? worldY : worldX
    const slot = Math.floor(along / JOIN_BORDER)
    for (const near of [slot, slot - 1, slot + 1]) {
      const entry = this.border.get(`${line}/${near}`)
      if (entry && Math.abs(entry[1]! - along) <= JOIN_BORDER) return entry[0]!
    }
    const node = this.addNode()
    this.border.set(`${line}/${slot}`, [node, along])
    return node
  }

  private addNode() {
    const node = this.nodeCount++
    if (node === this.firstOut.length) {
      this.firstOut = grow(this.firstOut)
      this.firstIn = grow(this.firstIn)
    }
    this.firstOut[node] = -1
    this.firstIn[node] = -1
    this.group.push(node)
    this.groupLength.push(0)
    return node
  }

  /** Memecah jalan tanpa persimpangan jadi potongan yang sama panjang. */
  private addChain(net: RawNet, chain: Chain, left: number, top: number, nodeOf: (raw: number) => number) {
    const { nodes, weights, forward, backward } = chain
    const xs = nodes.map(node => (left + net.x[node]!) * this.scale)
    const ys = nodes.map(node => (top + net.y[node]!) * this.scale)
    const travelled = [0]
    for (let i = 1; i < nodes.length; i++) travelled.push(travelled[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, ys[i]! - ys[i - 1]!))
    const total = travelled.at(-1)!
    if (total === 0) return
    const isLoop = nodes[0] === nodes.at(-1)
    const pieces = Math.max(isLoop ? 3 : 1, Math.round(total / this.scale / PIECE))

    let from = nodeOf(nodes[0]!)
    let next = 1
    let shape = [xs[0]!, ys[0]!]
    for (let piece = 1; piece <= pieces; piece++) {
      const isLast = piece === pieces
      const until = isLast ? total : total * piece / pieces
      const start = total * (piece - 1) / pieces
      let cost = 0
      let here = start
      while (next < nodes.length - 1 && travelled[next]! < until) {
        cost += (travelled[next]! - here) * weights[next - 1]!
        here = travelled[next]!
        shape.push(xs[next]!, ys[next]!)
        next++
      }
      cost += (until - here) * weights[next - 1]!
      const share = isLast ? 1 : (until - travelled[next - 1]!) / (travelled[next]! - travelled[next - 1]!)
      const x = isLast ? xs.at(-1)! : xs[next - 1]! + (xs[next]! - xs[next - 1]!) * share
      const y = isLast ? ys.at(-1)! : ys[next - 1]! + (ys[next]! - ys[next - 1]!) * share
      shape.push(x, y)
      const to = isLast ? nodeOf(nodes.at(-1)!) : this.addNode()
      this.addPiece(from, to, shape, until - start, cost, forward, backward)
      from = to
      shape = [x, y]
    }
  }

  private addPiece(from: number, to: number, shape: number[], length: number, cost: number, forward: boolean, backward: boolean) {
    while (this.shapeLength + shape.length > this.shape.length) this.shape = grow(this.shape)
    this.shape.set(shape, this.shapeLength)
    const start = this.shapeLength
    const count = shape.length / 2
    this.shapeLength += shape.length

    const [inX, inY] = direction(shape, 0)
    const [outX, outY] = direction(shape, shape.length - 4)
    const there = forward ? this.addArc(from, to, start, count, length, cost, shape.at(-2)!, shape.at(-1)!, inX, inY, outX, outY) : -1
    const back = backward ? this.addArc(to, from, start, -count, length, cost, shape[0]!, shape[1]!, -outX, -outY, -inX, -inY) : -1
    if (there >= 0) this.twin[there] = back
    if (back >= 0) this.twin[back] = there

    const a = this.rootOf(from)
    const b = this.rootOf(to)
    if (a !== b) {
      this.group[b] = a
      this.groupLength[a]! += this.groupLength[b]!
    }
    this.groupLength[a]! += length
  }

  private addArc(tail: number, head: number, shapeStart: number, shapeCount: number, length: number, cost: number, x: number, y: number, inX: number, inY: number, outX: number, outY: number) {
    const arc = this.arcCount++
    if (arc === this.head.length) this.growArcs()
    this.tail[arc] = tail
    this.head[arc] = head
    this.nextOut[arc] = this.firstOut[tail]!
    this.firstOut[tail] = arc
    this.nextIn[arc] = this.firstIn[head]!
    this.firstIn[head] = arc
    this.length[arc] = length
    this.cost[arc] = cost
    this.headX[arc] = x
    this.headY[arc] = y
    this.inX[arc] = inX
    this.inY[arc] = inY
    this.outX[arc] = outX
    this.outY[arc] = outY
    this.shapeStart[arc] = shapeStart
    this.shapeCount[arc] = shapeCount
    return arc
  }

  private growArcs() {
    this.tail = grow(this.tail)
    this.head = grow(this.head)
    this.nextOut = grow(this.nextOut)
    this.nextIn = grow(this.nextIn)
    this.twin = grow(this.twin)
    this.length = grow(this.length)
    this.cost = grow(this.cost)
    this.headX = grow(this.headX)
    this.headY = grow(this.headY)
    this.inX = grow(this.inX)
    this.inY = grow(this.inY)
    this.outX = grow(this.outX)
    this.outY = grow(this.outY)
    this.shapeStart = grow(this.shapeStart)
    this.shapeCount = grow(this.shapeCount)
  }
}

function grow<T extends Float64Array | Float32Array | Int32Array>(array: T): T {
  const bigger = new (array.constructor as new (length: number) => T)(array.length * 2)
  bigger.set(array)
  return bigger
}

function direction(shape: number[], at: number): [number, number] {
  const dx = shape[at + 2]! - shape[at]!
  const dy = shape[at + 3]! - shape[at + 1]!
  const length = Math.hypot(dx, dy) || 1
  return [dx / length, dy / length]
}

/** Jalan yang sudah dipotong di tiap persimpangan, tapi belum diringkas. */
interface RawNet {
  x: number[]
  y: number[]
  /** Ruas yang menyentuh tiap simpul. */
  edgesAt: number[][]
  a: number[]
  b: number[]
  weight: number[]
  forward: boolean[]
  backward: boolean[]
}

interface Chain {
  nodes: number[]
  weights: number[]
  forward: boolean
  backward: boolean
}

/**
 * Petak peta tidak menandai persimpangan, jadi dicari dari bentuknya: ujung jalan yang menyentuh jalan
 * lain, dan dua jalan setingkat yang berpotongan.
 */
function joinRoads(roads: Road[], mode: Mode, join: number): RawNet {
  const ax: number[] = []
  const ay: number[] = []
  const bx: number[] = []
  const by: number[] = []
  const levels: string[] = []
  const weights: number[] = []
  const directions: (-1 | 0 | 1)[] = []
  const startsRoad: boolean[] = []
  const endsRoad: boolean[] = []
  for (const road of roads) {
    const weight = reluctance(road, mode)
    if (weight === 0) continue
    const { points } = road
    const level = levelOf(road)
    const way = oneWay(road, mode)
    for (let i = 2; i < points.length; i += 2) {
      if (points[i] === points[i - 2] && points[i + 1] === points[i - 1]) continue
      ax.push(points[i - 2]!)
      ay.push(points[i - 1]!)
      bx.push(points[i]!)
      by.push(points[i + 1]!)
      levels.push(level)
      weights.push(weight)
      directions.push(way)
      startsRoad.push(i === 2)
      endsRoad.push(i === points.length - 2)
    }
  }

  const count = ax.length
  const cuts: number[][] = Array.from({ length: count }, () => [])
  const cells: number[][] = Array.from({ length: CELLS * CELLS }, () => [])
  const column = (value: number) => Math.min(CELLS - 1, Math.max(0, Math.floor(value / CELL)))
  for (let s = 0; s < count; s++) {
    const [left, right] = [column(Math.min(ax[s]!, bx[s]!) - join), column(Math.max(ax[s]!, bx[s]!) + join)]
    const [top, bottom] = [column(Math.min(ay[s]!, by[s]!) - join), column(Math.max(ay[s]!, by[s]!) + join)]
    for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) cells[row * CELLS + col]!.push(s)
  }

  const isNear = (x1: number, y1: number, x2: number, y2: number) => (x1 - x2) ** 2 + (y1 - y2) ** 2 <= join * join

  /** Memotong jalan lain yang disentuh titik ini di tengah-tengahnya. */
  const touch = (x: number, y: number, own: number, isRoadEnd: boolean) => {
    for (const s of cells[column(y) * CELLS + column(x)]!) {
      if (s === own || (!isRoadEnd && levels[s] !== levels[own])) continue
      const dx = bx[s]! - ax[s]!
      const dy = by[s]! - ay[s]!
      const share = ((x - ax[s]!) * dx + (y - ay[s]!) * dy) / (dx * dx + dy * dy)
      if (share <= 0 || share >= 1) continue
      const px = ax[s]! + dx * share
      const py = ay[s]! + dy * share
      if (!isNear(px, py, x, y) || isNear(px, py, ax[s]!, ay[s]!) || isNear(px, py, bx[s]!, by[s]!)) continue
      cuts[s]!.push(share, x, y)
    }
  }
  for (let s = 0; s < count; s++) {
    touch(ax[s]!, ay[s]!, s, startsRoad[s]!)
    touch(bx[s]!, by[s]!, s, endsRoad[s]!)
  }

  for (let cell = 0; cell < cells.length; cell++) {
    const list = cells[cell]!
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!
      const sx = bx[s]! - ax[s]!
      const sy = by[s]! - ay[s]!
      for (let j = i + 1; j < list.length; j++) {
        const o = list[j]!
        if (levels[s] !== levels[o]) continue
        const ox = bx[o]! - ax[o]!
        const oy = by[o]! - ay[o]!
        const cross = sx * oy - sy * ox
        if (cross === 0) continue
        const alongS = ((ax[o]! - ax[s]!) * oy - (ay[o]! - ay[s]!) * ox) / cross
        const alongO = ((ax[o]! - ax[s]!) * sy - (ay[o]! - ay[s]!) * sx) / cross
        if (alongS <= 0 || alongS >= 1 || alongO <= 0 || alongO >= 1) continue
        const x = ax[s]! + sx * alongS
        const y = ay[s]! + sy * alongS
        // Dua jalan bisa bertemu di beberapa sel. Potongannya cukup dicatat di sel tempat titiknya.
        if (column(y) * CELLS + column(x) !== cell) continue
        if (!isNear(x, y, ax[s]!, ay[s]!) && !isNear(x, y, bx[s]!, by[s]!)) cuts[s]!.push(alongS, x, y)
        if (!isNear(x, y, ax[o]!, ay[o]!) && !isNear(x, y, bx[o]!, by[o]!)) cuts[o]!.push(alongO, x, y)
      }
    }
  }

  const net: RawNet = { x: [], y: [], edgesAt: [], a: [], b: [], weight: [], forward: [], backward: [] }
  const nodeCells = new Map<number, number[]>()
  const nodeCell = (x: number, y: number) => (Math.floor(y / join) + 1) * 8192 + Math.floor(x / join) + 1
  const nodeAt = (x: number, y: number) => {
    const home = nodeCell(x, y)
    for (let row = -8192; row <= 8192; row += 8192) {
      for (let col = -1; col <= 1; col++) {
        for (const node of nodeCells.get(home + row + col) ?? []) if (isNear(net.x[node]!, net.y[node]!, x, y)) return node
      }
    }
    const node = net.x.length
    net.x.push(x)
    net.y.push(y)
    net.edgesAt.push([])
    const list = nodeCells.get(home)
    if (list) list.push(node)
    else nodeCells.set(home, [node])
    return node
  }

  const edges = new Map<number, number>()
  const connect = (from: number, to: number, weight: number, way: -1 | 0 | 1) => {
    if (from === to) return
    const [a, b] = from < to ? [from, to] : [to, from]
    const goes = way !== -1
    const returns = way !== 1
    const key = a * 1_000_000 + b
    let edge = edges.get(key)
    if (edge === undefined) {
      edge = net.a.length
      edges.set(key, edge)
      net.a.push(a)
      net.b.push(b)
      net.weight.push(weight)
      net.forward.push(false)
      net.backward.push(false)
      net.edgesAt[a]!.push(edge)
      net.edgesAt[b]!.push(edge)
    }
    net.weight[edge] = Math.min(net.weight[edge]!, weight)
    if (a === from ? goes : returns) net.forward[edge] = true
    if (a === from ? returns : goes) net.backward[edge] = true
  }

  for (let s = 0; s < count; s++) {
    const cut = cuts[s]!
    let previous = nodeAt(ax[s]!, ay[s]!)
    if (cut.length > 0) {
      const order = Array.from({ length: cut.length / 3 }, (_, i) => i * 3).sort((i, j) => cut[i]! - cut[j]!)
      for (const i of order) {
        const node = nodeAt(cut[i + 1]!, cut[i + 2]!)
        connect(previous, node, weights[s]!, directions[s]!)
        previous = node
      }
    }
    connect(previous, nodeAt(bx[s]!, by[s]!), weights[s]!, directions[s]!)
  }
  return net
}

/** Simpul di tepi petak masih bisa bersambung ke petak sebelahnya. */
const isOnBorder = ({ x, y }: RawNet, node: number) => x[node] === 0 || y[node] === 0 || x[node] === TILE_UNITS || y[node] === TILE_UNITS

/** Membuang jalan buntu dari ujungnya, terus sampai bertemu jalan yang tidak buntu. */
function dropDeadEnds(net: RawNet) {
  const { edgesAt, a, b } = net
  const isDeadEnd = (node: number) => edgesAt[node]!.length === 1 && !isOnBorder(net, node)
  const waiting = edgesAt.flatMap((_, node) => isDeadEnd(node) ? [node] : [])
  while (waiting.length > 0) {
    const node = waiting.pop()!
    // Ruasnya bisa sudah dibuang dari ujung yang lain.
    const edge = edgesAt[node]![0]
    if (edge === undefined) continue
    const next = a[edge] === node ? b[edge]! : a[edge]!
    edgesAt[node] = []
    edgesAt[next] = edgesAt[next]!.filter(other => other !== edge)
    if (isDeadEnd(next)) waiting.push(next)
  }
}

/** Rangkaian ruas di antara dua persimpangan. Simpul yang hanya berupa belokan ikut terangkai. */
function* chains(net: RawNet): Generator<Chain> {
  const { x, edgesAt, a, b, weight, forward, backward } = net
  const leaves = (edge: number, node: number) => a[edge] === node ? forward[edge]! : backward[edge]!
  const arrives = (edge: number, node: number) => a[edge] === node ? backward[edge]! : forward[edge]!
  const other = (edge: number, node: number) => a[edge] === node ? b[edge]! : a[edge]!
  const isBend = edgesAt.map((edges, node) => {
    if (edges.length !== 2 || isOnBorder(net, node)) return false
    const [first, second] = edges as [number, number]
    return leaves(first, node) === arrives(second, node) && arrives(first, node) === leaves(second, node)
  })
  const isUsed = new Uint8Array(a.length)

  function follow(start: number, first: number): Chain {
    const nodes = [start]
    const weights: number[] = []
    let node = start
    let edge = first
    for (;;) {
      isUsed[edge] = 1
      node = other(edge, node)
      nodes.push(node)
      weights.push(weight[edge]!)
      if (!isBend[node] || node === start) break
      const [one, two] = edgesAt[node] as [number, number]
      edge = edge === one ? two : one
    }
    return { nodes, weights, forward: leaves(first, start), backward: arrives(first, start) }
  }

  for (const wantBend of [false, true]) {
    for (let node = 0; node < x.length; node++) {
      if (isBend[node] !== wantBend) continue
      for (const edge of edgesAt[node]!) if (!isUsed[edge]) yield follow(node, edge)
    }
  }
}
