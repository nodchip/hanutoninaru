import { HEIGHT, WIDTH, type Link, type Point, type Position, type Puzzle } from './puzzle'
import { IMPACT_HOLD, lightTime } from './feedback'

type Preview = ReturnType<Puzzle['preview']>
export const dotRadius = (point: Point) => 7 + point.radius * .09
const neon = ['#fff697', '#ff7ce9', '#8afffb', '#c7a0ff', '#ffffff']
type Impact = { point: Position; links: Link[]; lights: number[]; start: number; crown: string }

export class Board {
  private ctx: CanvasRenderingContext2D
  private observer: ResizeObserver
  private hovered?: number
  private usingKeys = false
  private touch?: number
  private animation = 0
  private motion = !matchMedia('(prefers-reduced-motion: reduce)').matches
  private effect?: Impact

  constructor(readonly canvas: HTMLCanvasElement, readonly puzzle: Puzzle, select: (id: number) => void,
    private readonly terminal: boolean, private readonly onPreview: (preview: Preview, touching: boolean, usingKeys: boolean) => void) {
    this.ctx = canvas.getContext('2d')!
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas)
    const hit = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      const x = (event.clientX - rect.left) * WIDTH / rect.width
      const y = (event.clientY - rect.top) * HEIGHT / rect.height
      if (x < 0 || x > WIDTH || y < 0 || y > HEIGHT) return
      const padding = (event.pointerType === 'mouse' ? 4 : 2.5) * WIDTH / rect.width
      let best = Infinity
      let id: number | undefined
      for (const point of puzzle.stage.points) {
        if (puzzle.selected.includes(point.id)) continue
        const distance = (point.x - x) ** 2 + (point.y - y) ** 2
        if (distance < best && distance <= (dotRadius(point) + padding) ** 2) {
          best = distance
          id = point.id
        }
      }
      return id
    }
    const preview = (id?: number, usingKeys = false) => {
      if (this.hovered === id && this.usingKeys === usingKeys) return
      this.usingKeys = usingKeys
      this.hovered = id
      this.refresh()
    }
    canvas.onpointermove = event => {
      if (event.pointerType === 'mouse' || event.pointerId === this.touch) preview(hit(event))
    }
    canvas.onpointerleave = event => { if (event.pointerType === 'mouse' && !this.usingKeys) preview() }
    const cancelTouch = (event: PointerEvent) => {
      if (event.pointerId !== this.touch) return
      this.touch = undefined
      this.hovered = undefined
      this.refresh()
    }
    canvas.onpointercancel = canvas.onlostpointercapture = cancelTouch
    // The board handles the gesture itself. Suppress the browser's synthesized
    // mouse gesture so a drag cannot consume the next tap on a tool button.
    canvas.addEventListener('touchstart', event => event.preventDefault(), { passive: false })
    canvas.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0) return
      this.usingKeys = false
      if (event.pointerType === 'mouse') {
        const id = hit(event)
        if (id !== undefined) select(id)
        return
      }
      this.touch = event.pointerId
      canvas.setPointerCapture(event.pointerId)
      this.hovered = hit(event)
      this.refresh()
    }
    canvas.onpointerup = event => {
      if (event.pointerId !== this.touch) return
      const id = hit(event)
      const confirmed = id !== undefined && id === this.hovered
      cancelTouch(event)
      if (confirmed) select(id)
    }
    const available = () => puzzle.stage.points.filter(point => !puzzle.selected.includes(point.id))
    const first = (points: Point[]) => points.reduce<Point | undefined>((best, point) =>
      !best || point.y < best.y || (point.y === best.y && point.x < best.x) ? point : best, undefined)
    canvas.onfocus = () => {
      if (canvas.matches(':focus-visible') && !puzzle.result.cleared) preview(first(available())?.id, true)
    }
    canvas.onblur = () => { if (this.usingKeys) preview() }
    const directions: Record<string, [number, number] | undefined> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    }
    canvas.onkeydown = event => {
      if (puzzle.result.cleared || event.altKey || event.ctrlKey || event.metaKey) return
      const direction = directions[event.key]
      const isSelect = event.key === 'Enter' || event.key === ' '
      if (!direction && !isSelect) return
      event.preventDefault()
      const points = available()
      const origin = puzzle.stage.points.find(point => point.id === this.hovered)
      if (isSelect) {
        if (event.repeat) return
        if (this.usingKeys && origin && !points.includes(origin)) return
        const target = this.usingKeys && origin && points.includes(origin) ? origin : first(points)
        if (target) {
          preview(target.id, true)
          select(target.id)
        }
        return
      }
      if (!origin) { preview(first(points)?.id, true); return }
      const [dx, dy] = direction!
      let best: Point | undefined
      let score = Infinity
      for (const point of points) {
        const forward = (point.x - origin.x) * dx + (point.y - origin.y) * dy
        if (forward <= 0) continue
        const side = (point.x - origin.x) * dy - (point.y - origin.y) * dx
        const distance = forward ** 2 + 3 * side ** 2
        if (distance < score) { best = point; score = distance }
      }
      preview(best?.id ?? (points.includes(origin) ? origin.id : first(points)?.id), true)
    }
    this.resize()
  }

  destroy() { this.observer.disconnect(); this.clearEffects() }

  refresh() {
    this.onPreview(this.prediction(), this.touch !== undefined, this.usingKeys)
    this.draw()
  }

  private prediction() {
    return this.hovered === undefined ? undefined : this.puzzle.preview(this.hovered)
  }

  celebrate(point: Position, links: Link[], lights: number[], crown: string) {
    this.clearEffects()
    if (!this.motion || this.terminal) return
    this.effect = { point, links, lights, start: performance.now(), crown }
    const tick = (now: number) => {
      if (!this.effect) return
      if (now - this.effect.start > Math.max(crown ? 1330 : 780, lightTime(lights.length) + 360)) this.effect = undefined
      this.draw()
      if (this.effect) this.animation = requestAnimationFrame(tick)
    }
    this.animation = requestAnimationFrame(tick)
  }

  clearEffects() {
    cancelAnimationFrame(this.animation)
    this.effect = undefined
  }

  private resize() {
    const scale = window.devicePixelRatio || 1
    this.canvas.width = Math.max(1, Math.round(this.canvas.clientWidth * scale))
    this.canvas.height = Math.max(1, Math.round(this.canvas.clientHeight * scale))
    this.draw()
  }

  private circle(p: Position, radius: number, fill: string, stroke?: string) {
    const ctx = this.ctx
    ctx.beginPath()
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
    ctx.fillStyle = fill
    ctx.fill()
    if (stroke) {
      ctx.strokeStyle = stroke
      ctx.lineWidth = 2
      ctx.stroke()
    }
  }

  private line({ a, b }: { a: Position; b: Position }, width: number, color: string) {
    const ctx = this.ctx
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.lineCap = 'round'
    ctx.stroke()
  }

  private blocked(preview: Preview, color: string) {
    if (!preview) return
    for (const segment of preview.blockedLinks) {
      this.ctx.setLineDash([3, 6])
      this.line(segment, 2, color)
      this.ctx.setLineDash([])
      const { x, y } = segment.b
      this.circle(segment.b, 9, this.terminal ? '#182120' : '#1c142f', color)
      this.line({ a: { x: x - 3.5, y: y - 3.5 }, b: { x: x + 3.5, y: y + 3.5 } }, 2, color)
      this.line({ a: { x: x - 3.5, y: y + 3.5 }, b: { x: x + 3.5, y: y - 3.5 } }, 2, color)
    }
  }

  private previewMarks(preview: Preview, color: string) {
    if (!preview) return
    const { ctx, puzzle } = this
    for (const point of puzzle.stage.points) {
      if (!preview.newlyLit.has(point.id)) continue
      const radius = dotRadius(point) + 6
      ctx.beginPath()
      ctx.moveTo(point.x, point.y - radius)
      ctx.lineTo(point.x + radius, point.y)
      ctx.lineTo(point.x, point.y + radius)
      ctx.lineTo(point.x - radius, point.y)
      ctx.closePath()
      ctx.lineWidth = 3
      ctx.strokeStyle = color
      ctx.stroke()
    }
    const radius = dotRadius(preview.point)
    this.circle(preview.point, radius + 11, '#0000', color)
    this.circle(preview.point, radius + 5, '#0000', color)
  }

  private impact(fx: Impact, elapsed: number) {
    const ctx = this.ctx
    const time = Math.max(0, elapsed - IMPACT_HOLD)
    ctx.save()
    const flash = Math.max(0, 1 - elapsed / 138)
    if (flash) {
      const halo = ctx.createRadialGradient(fx.point.x, fx.point.y, 0, fx.point.x, fx.point.y, 240)
      halo.addColorStop(0, `rgba(255,225,255,${flash * .42})`)
      halo.addColorStop(1, '#d49aff00')
      ctx.fillStyle = halo
      ctx.fillRect(0, 0, WIDTH, HEIGHT)
    }
    neon.slice(0, 4).forEach((color, i) => {
      const wave = (time - i * 43) / 430
      if (wave < 0 || wave >= 1) return
      ctx.globalAlpha = (1 - wave) * .85
      this.circle(fx.point, 13 + (1 - (1 - wave) ** 2) * (122 + i * 13), '#fff0', color)
    })
    const burst = time / 680
    if (burst < 1) {
      ctx.globalAlpha = (1 - burst) ** 1.2
      for (let i = 0; i < 43; i++) {
        const angle = i * 2.39996
        const speed = 65 + (i * 31) % 183
        const dx = Math.cos(angle) * speed
        const dy = Math.sin(angle) * speed
        const distance = 1 - (1 - burst) ** 2
        const x = fx.point.x + dx * distance
        const y = fx.point.y + dy * distance + 65 * burst ** 2
        const color = neon[i % neon.length]
        if (i % 4 === 0) {
          this.line({ a: { x: x - 5, y }, b: { x: x + 5, y } }, 1.8, color)
          this.line({ a: { x, y: y - 7 }, b: { x, y: y + 7 } }, 1.8, color)
          this.circle({ x, y }, 2.5, '#fff')
        } else {
          this.line({ a: { x, y }, b: { x: x - dx * .044, y: y - dy * .044 } }, 2 + i % 3, color)
        }
      }
    }
    const beam = time / 345
    if (beam < 1) {
      ctx.globalAlpha = 1 - beam * .72
      ctx.shadowColor = '#4ffff2'
      ctx.shadowBlur = 22
      for (const { a, b } of fx.links) {
        const origin = a === fx.point ? a : b
        const end = origin === a ? b : a
        const progress = Math.min(1, beam * 2)
        const dx = end.x - origin.x
        const dy = end.y - origin.y
        const length = Math.hypot(dx, dy) || 1
        const tip = { x: origin.x + dx * progress, y: origin.y + dy * progress }
        this.line({ a: origin, b: tip }, 10, '#72fff1')
        this.line({ a: origin, b: tip }, 2, '#fff')
        ctx.beginPath()
        ctx.moveTo(origin.x, origin.y)
        for (let j = 1; j <= 7; j++) {
          const t = j / 8
          const offset = Math.sin(j * 12.4 + Math.floor(time / 38)) * 11
          ctx.lineTo(origin.x + dx * progress * t - dy / length * offset,
            origin.y + dy * progress * t + dx / length * offset)
        }
        ctx.lineTo(tip.x, tip.y)
        ctx.strokeStyle = '#e4d5ff'
        ctx.lineWidth = 2
        ctx.stroke()
        this.circle(tip, 6, '#fff')
      }
      ctx.shadowBlur = 0
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    if (time < 760 && (fx.links.length || fx.lights.length)) {
      ctx.globalAlpha = Math.min(1, time / 42, (760 - time) / 170)
      ctx.font = '900 29px system-ui, sans-serif'
      const label = [fx.links.length ? 'LINK!' : '', fx.lights.length ? `+${fx.lights.length}` : ''].filter(Boolean).join('  ')
      const x = Math.max(78, Math.min(WIDTH - 78, fx.point.x))
      const y = Math.max(32, fx.point.y - 30 - time * .077)
      ctx.strokeStyle = '#271252'
      ctx.lineWidth = 6
      ctx.strokeText(label, x, y)
      ctx.fillStyle = '#fff9a2'
      ctx.fillText(label, x, y)
    }
    if (fx.crown && time > 180) {
      const t = (time - 180) / 1000
      ctx.globalAlpha = Math.max(0, 1 - t)
      for (let i = 0; i < 68; i++) {
        const side = i % 2 ? 1 : -1
        const x = WIDTH / 2 + side * (42 + t * (85 + (i * 51) % 330))
        const y = 220 - t * (200 + (i * 57) % 520) + 465 * t ** 2
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(i * .83 + t * (3 + i % 5))
        ctx.fillStyle = neon[i % neon.length]
        ctx.fillRect(-4, -2, 9 + i % 7, 4 + i % 4)
        ctx.restore()
      }
      ctx.globalAlpha = Math.min(1, t * 12, Math.max(0, (1 - t) * 2))
      ctx.font = '900 italic 58px system-ui, sans-serif'
      ctx.strokeStyle = '#8c3be7'
      ctx.lineWidth = 8
      ctx.strokeText(fx.crown, WIDTH / 2, 73 - t * 18)
      ctx.fillStyle = '#fffab6'
      ctx.fillText(fx.crown, WIDTH / 2, 73 - t * 18)
    }
    ctx.restore()
  }

  draw() {
    const { canvas, ctx, puzzle } = this
    const { stage, selected, result } = puzzle
    ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0)
    const preview = this.prediction()
    if (this.terminal) {
      this.drawTerminal(preview)
      return
    }
    const fx = this.effect
    const elapsed = fx ? Math.max(0, performance.now() - fx.start) : Infinity
    const grid = ctx.createRadialGradient(370, 220, 12, 360, 240, 510)
    grid.addColorStop(0, '#272055')
    grid.addColorStop(1, '#12102b')
    ctx.fillStyle = grid
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
    ctx.save()
    const shake = Math.max(0, 1 - elapsed / 180) ** 2 * 10
    if (shake) ctx.translate(Math.sin(elapsed / 14 + 1) * shake, Math.cos(elapsed / 18) * shake * .56)
    for (let x = 24; x < WIDTH; x += 24) {
      for (let y = 24; y < HEIGHT; y += 24) {
        ctx.fillStyle = '#b8abff26'
        ctx.fillRect(x, y, 1.4, 1.4)
      }
    }
    const link = (wire: Link, ghost: boolean) => {
      this.line(wire, stage.band * 2, ghost ? '#ffca542a' : '#55f8ff36')
      this.line(wire, 2, ghost ? '#ffca54' : '#55f8ff')
    }
    for (const wire of result.links) {
      const forming = fx?.links.some(w => w.a === wire.a && w.b === wire.b)
      if (!forming || elapsed > IMPACT_HOLD + 170) link(wire, false)
    }
    for (const p of stage.points) {
      if (!selected.includes(p.id)) continue
      const progress = fx?.point === p ? Math.max(.07, Math.min(1, (elapsed - IMPACT_HOLD) / 250)) : 1
      this.circle(p, p.radius * (1 - (1 - progress) ** 3), '#8e71ff22', '#a98cff')
    }
    if (preview) {
      ctx.setLineDash([6, 6])
      this.circle(preview.point, preview.point.radius, '#ffca541c', '#ffca54')
      for (const wire of preview.links) link(wire, true)
      ctx.setLineDash([])
    }
    for (const wall of stage.walls) {
      this.line(wall, 10, '#f17189')
      ctx.setLineDash([1, 7])
      this.line(wall, 2, '#ffd4de')
      ctx.setLineDash([])
    }
    this.blocked(preview, '#ff9b9f')
    for (const p of stage.points) {
      if (selected.includes(p.id)) continue
      const lightIndex = fx?.lights.indexOf(p.id) ?? -1
      const since = lightIndex < 0 ? Infinity : elapsed - lightTime(lightIndex)
      const covered = result.covered.has(p.id)
      const glowing = covered && since >= 0
      const swell = since >= 0 && since < 320 ? Math.sin(since * .026) * (1 - since / 320) : 0
      const radius = dotRadius(p)
      ctx.shadowBlur = glowing ? 18 + 16 * Math.abs(swell) : covered ? 2 : 11
      ctx.shadowColor = covered ? '#50ffff' : '#fb82ff'
      this.circle(p, radius + swell * 9, glowing ? '#72fff1' : covered ? '#437d80' : '#ff9bfe',
        covered ? '#cbfff5' : '#fff9ff')
      ctx.shadowBlur = 0
      if (covered) this.circle(p, radius * .34, '#e5fffa')
    }
    if (fx) this.impact(fx, elapsed)
    ctx.restore()
    this.previewMarks(preview, '#ffe194')
  }

  private drawTerminal(preview: Preview) {
    const { ctx, puzzle } = this
    const { stage, selected, result } = puzzle
    ctx.fillStyle = '#182120'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
    for (let x = 24; x < WIDTH; x += 24) {
      this.line({ a: { x, y: 0 }, b: { x, y: HEIGHT } }, 1, x % 96 ? '#273332' : '#364544')
    }
    for (let y = 24; y < HEIGHT; y += 24) {
      this.line({ a: { x: 0, y }, b: { x: WIDTH, y } }, 1, y % 96 ? '#273332' : '#364544')
    }
    for (const wire of result.links) {
      this.line(wire, stage.band * 2, preview ? '#a5bea50d' : '#a5bea51c')
      this.line(wire, 2, preview ? '#687f74' : '#9eb7ad')
      if (!preview) this.line({ a: { x: wire.a.x, y: wire.a.y + 4 }, b: { x: wire.b.x, y: wire.b.y + 4 } }, 1, '#647770')
    }
    for (const p of stage.points) {
      if (selected.includes(p.id)) this.circle(p, p.radius, '#95b4a019', '#738e80')
    }
    if (preview) {
      this.circle(preview.point, preview.point.radius, '#cdb88b22')
      ctx.setLineDash([6, 6])
      this.circle(preview.point, preview.point.radius, '#ffffff00', '#d6bd8b')
      for (const wire of preview.links) {
        ctx.setLineDash([])
        this.line(wire, stage.band * 2, '#cdb88b25')
        ctx.setLineDash([6, 6])
        this.line(wire, 3.5, '#ead098')
      }
      ctx.setLineDash([])
    }
    for (const wall of stage.walls) {
      this.line(wall, 9, '#746e61')
      const dx = wall.b.x - wall.a.x
      const dy = wall.b.y - wall.a.y
      const length = Math.hypot(dx, dy)
      const pieces = Math.ceil(length / 13)
      for (let i = 0; i <= pieces; i++) {
        const t = i / pieces
        const x = wall.a.x + dx * t
        const y = wall.a.y + dy * t
        ctx.save()
        ctx.translate(x + (i % 3 - 1) * 4, y + (i % 4 - 1) * 3)
        ctx.rotate(i * .9)
        ctx.fillStyle = i % 2 ? '#8b8576' : '#a69a81'
        ctx.fillRect(-5, -4, 9 + i % 3, 7)
        ctx.restore()
      }
    }
    this.blocked(preview, '#dcb18d')
    for (const p of stage.points) {
      if (selected.includes(p.id)) {
        this.line({ a: { x: p.x, y: p.y - 18 }, b: { x: p.x, y: p.y + 15 } }, 4, '#d0d9ca')
        for (const offset of [-12, -6]) {
          this.line({ a: { x: p.x - 9, y: p.y + offset }, b: { x: p.x + 9, y: p.y + offset } }, 3, '#d0d9ca')
        }
        if (selected.at(-1) === p.id) this.circle(p, 20, '#dfc48f13', '#d8bd86')
        this.circle(p, 2.5, '#dfc48f')
        continue
      }
      const color = result.covered.has(p.id) ? '#c6dfca' : '#d8bc91'
      this.circle(p, dotRadius(p), '#1e2a28', color)
      this.circle({ x: p.x, y: p.y - 3 }, 3, color)
      this.line({ a: { x: p.x, y: p.y + 3 }, b: { x: p.x, y: p.y + 6 } }, 5, color)
    }
    this.previewMarks(preview, '#e0c28e')
  }
}
