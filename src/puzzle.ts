export const WIDTH = 720
export const HEIGHT = 480

export interface Position { x: number; y: number }
export interface Point extends Position { id: number; radius: number }
export interface Segment { a: Position; b: Position }
export interface Link { a: Point; b: Point }
export interface Stage {
  id: number
  title: string
  hint: string
  points: Point[]
  walls: Segment[]
  reach: number
  band: number
  optimalClicks: number
}

const distanceSquared = (a: Position, b: Position) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
const epsilon = 1e-8

export function inCircle(p: Position, center: Position, radius: number) {
  return distanceSquared(p, center) <= radius ** 2 + epsilon
}

export function inCapsule(p: Position, { a, b }: Segment, radius: number) {
  const length = distanceSquared(a, b)
  if (length === 0) return inCircle(p, a, radius)
  const projection = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length
  const t = Math.max(0, Math.min(1, projection))
  return inCircle(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, radius)
}

export function intersects(first: Segment, second: Segment) {
  const side = ({ a, b }: Segment, p: Position) => {
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
    return Math.abs(cross) <= epsilon ? 0 : Math.sign(cross)
  }
  const overlaps = (a: number, b: number, c: number, d: number) =>
    Math.max(Math.min(a, b), Math.min(c, d)) <= Math.min(Math.max(a, b), Math.max(c, d)) + epsilon
  return overlaps(first.a.x, first.b.x, second.a.x, second.b.x)
    && overlaps(first.a.y, first.b.y, second.a.y, second.b.y)
    && side(first, second.a) * side(first, second.b) <= 0
    && side(second, first.a) * side(second, first.b) <= 0
}

function withinReach(stage: Stage, link: Link) {
  return stage.reach > 0 && inCircle(link.a, link.b, stage.reach)
}

function canLink(stage: Stage, link: Link) {
  return withinReach(stage, link) && !stage.walls.some(wall => intersects(link, wall))
}

function stopAtWall({ a, b }: Link, walls: Segment[]) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  let first = Infinity
  for (const wall of walls) {
    if (!intersects({ a, b }, wall)) continue
    if (!length) return a
    const wx = wall.b.x - wall.a.x
    const wy = wall.b.y - wall.a.y
    const offsetX = wall.a.x - a.x
    const offsetY = wall.a.y - a.y
    const cross = dx * wy - dy * wx
    const projection = (p: Position) => ((p.x - a.x) * dx + (p.y - a.y) * dy) / length
    const fraction = Math.abs(cross) > epsilon
      ? (offsetX * wy - offsetY * wx) / cross
      : Math.min(projection(wall.a), projection(wall.b))
    first = Math.min(first, Math.max(0, Math.min(1, fraction)))
  }
  if (Number.isFinite(first)) return { x: a.x + first * dx, y: a.y + first * dy }
}

export function evaluateCoverage(stage: Stage, selectedIds: readonly number[]) {
  const selected = stage.points.filter(point => selectedIds.includes(point.id))
  const links: Link[] = []
  selected.forEach((a, i) => {
    for (const b of selected.slice(i + 1)) {
      const link = { a, b }
      if (canLink(stage, link)) links.push(link)
    }
  })
  const covered = new Set(stage.points.filter(p =>
    selected.some(a => inCircle(p, a, a.radius)) || links.some(link => inCapsule(p, link, stage.band)),
  ).map(p => p.id))
  return { covered, links, cleared: selected.length > 0 && covered.size === stage.points.length }
}

// Search by cardinality. Each step adds the new circle and its links to the
// existing union. Thus the first complete union proves the minimum.
export function solve(stage: Stage): number[] {
  const { points } = stage
  const mask = (includes: (point: Point) => boolean) =>
    points.reduce((bits, point, i) => includes(point) ? bits | (1n << BigInt(i)) : bits, 0n)
  const complete = (1n << BigInt(points.length)) - 1n
  const circles = points.map(a => mask(p => inCircle(p, a, a.radius)))
  const bands = points.map(a => points.map(b => canLink(stage, { a, b })
    ? mask(p => inCapsule(p, { a, b }, stage.band)) : 0n))
  // Upper bound on coverage still reachable from a suffix, even if every
  // remaining point were chosen. Reject branches that have stranded a point.
  const tails = bands.map(row => {
    const union = Array<bigint>(points.length + 1).fill(0n)
    for (let i = points.length - 1; i >= 0; i--) union[i] = union[i + 1] | row[i]
    return union
  })
  const suffix = Array<bigint>(points.length + 1).fill(0n)
  for (let i = points.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1] | circles[i] | tails[i][i + 1]
  const selected: number[] = []
  function search(start: number, left: number, covered: bigint): boolean {
    if (covered === complete) return true
    if (left === 0 || selected.reduce((bits, i) => bits | tails[i][start], covered | suffix[start]) !== complete) return false
    for (let i = start; i <= points.length - left; i++) {
      const next = selected.reduce((bits, j) => bits | bands[i][j], covered | circles[i])
      selected.push(i)
      if (search(i + 1, left - 1, next)) return true
      selected.pop()
    }
    return false
  }
  for (let size = 1; size <= points.length; size++) {
    if (search(0, size, 0n)) return selected.map(i => points[i].id)
  }
  return []
}

export class Puzzle {
  readonly stage: Stage
  private history: number[] = []
  result: ReturnType<typeof evaluateCoverage>

  constructor(stage: Stage) {
    this.stage = stage
    this.result = evaluateCoverage(stage, [])
  }

  get selected(): readonly number[] { return this.history }

  preview(id: number) {
    const point = this.stage.points.find(candidate => candidate.id === id)
    if (!point || this.history.includes(id) || this.result.cleared) return
    const result = evaluateCoverage(this.stage, [...this.history, id])
    const blockedLinks = this.stage.points.flatMap(other => {
      const link = { a: point, b: other }
      if (!this.history.includes(other.id) || !withinReach(this.stage, link)) return []
      const stop = stopAtWall(link, this.stage.walls)
      return stop ? [{ a: point, b: stop }] : []
    })
    return {
      point,
      links: result.links.filter(({ a, b }) => a.id === id || b.id === id),
      remaining: this.stage.points.length - result.covered.size,
      newlyLit: new Set([...result.covered].filter(other => other !== id && !this.result.covered.has(other))),
      blockedLinks,
    }
  }

  select(id: number) {
    if (this.result.cleared || this.history.includes(id) || !this.stage.points.some(p => p.id === id)) return false
    this.history.push(id)
    this.update()
    return true
  }

  undo() { this.history.pop(); this.update() }
  reset() { this.history = []; this.update() }
  private update() { this.result = evaluateCoverage(this.stage, this.history) }
}
