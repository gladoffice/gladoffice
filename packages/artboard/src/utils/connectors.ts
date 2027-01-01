// SPDX-License-Identifier: Apache-2.0
/**
 * Connectors (docs/spec/parity/slides-replacement.md, rows 82 and 178): PowerPoint's
 * straight, elbow and curved connectors. A connector runs between two corners of its box
 * (the top left to the bottom right, unless flipped), so it maps onto PowerPoint's
 * `p:cxnSp` (box, flipH/flipV, `bentConnector3` / `curvedConnector3`). An end glued to
 * an element's connection site moves with it: `routeConnectors` re-derives the box after
 * every change.
 */
import type { CanvasElement, Connector, LineCap, LineElement, Page } from '../types'
import { drawnGeometry, drawnSvg } from './drawn'
import { compoundBands } from './outline'

interface Point {
  x: number
  y: number
}

/** The connector's two ends, in page px. */
export function connectorEnds(el: LineElement): { start: Point; end: Point } {
  const c = el.connector!
  const left = el.x
  const right = el.x + el.width
  const top = el.y
  const bottom = el.y + el.height
  return {
    start: { x: c.flipH ? right : left, y: c.flipV ? bottom : top },
    end: { x: c.flipH ? left : right, y: c.flipV ? top : bottom },
  }
}

/** The box and flips of a connector from `start` to `end`. */
export function connectorBox(start: Point, end: Point) {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
    flipH: end.x < start.x,
    flipV: end.y < start.y,
  }
}

/**
 * An element's connection sites, in PowerPoint's order for a rectangle: the middle of
 * the top, left, bottom and right sides, turned with the element.
 */
export function connectionSites(el: CanvasElement): Point[] {
  const cx = el.x + el.width / 2
  const cy = el.y + el.height / 2
  const a = ((el.rotation ?? 0) * Math.PI) / 180
  const turn = (dx: number, dy: number): Point => ({
    x: cx + dx * Math.cos(a) - dy * Math.sin(a),
    y: cy + dx * Math.sin(a) + dy * Math.cos(a),
  })
  return [
    turn(0, -el.height / 2),
    turn(-el.width / 2, 0),
    turn(0, el.height / 2),
    turn(el.width / 2, 0),
  ]
}

/** The site nearest `point` within `radius` (page px) on any element but `except`. */
export function nearestSite(
  page: Page,
  point: Point,
  radius: number,
  except: string,
): { id: string; site: number; at: Point } | null {
  let best: { id: string; site: number; at: Point } | null = null
  let bestDistance = radius
  for (const el of page.elements) {
    if (el.id === except || el.hidden || el.type === 'line') continue
    connectionSites(el).forEach((at, site) => {
      const d = Math.hypot(at.x - point.x, at.y - point.y)
      if (d <= bestDistance) {
        bestDistance = d
        best = { id: el.id, site, at }
      }
    })
  }
  return best
}

const leaves = (end: { id: string } | undefined, moving: ReadonlySet<string>) =>
  !!end && !moving.has(end.id)

/** a connector moved without an element it joins, which lets go of it (PowerPoint) */
export const letsGo = (el: CanvasElement | null | undefined, moving: ReadonlySet<string>) =>
  el?.type === 'line' && (leaves(el.connector?.start, moving) || leaves(el.connector?.end, moving))

/** takes off the ends whose elements stay behind; in place */
export function letGo(el: CanvasElement, moving: ReadonlySet<string>): void {
  if (el.type !== 'line' || !el.connector) return
  if (leaves(el.connector.start, moving)) delete el.connector.start
  if (leaves(el.connector.end, moving)) delete el.connector.end
}

/**
 * The glued connectors of `now` that may need routing after a change from `was` (both plain
 * pages; immer keeps an unchanged element the same object): a connector that changed itself,
 * or whose end's element changed or is gone. Typing in one label routes only its own lines.
 */
export function connectorsToRoute(was: Page | undefined, now: Page): Set<string> {
  const out = new Set<string>()
  const before = new Map(was?.elements.map((e) => [e.id, e]))
  const after = new Map(now.elements.map((e) => [e.id, e]))
  const moved = (id: string) => !before.has(id) || before.get(id) !== after.get(id)
  for (const el of now.elements) {
    if (el.type !== 'line' || !el.connector) continue
    const { start, end } = el.connector
    if (!start && !end) continue
    if (moved(el.id) || (start && moved(start.id)) || (end && moved(end.id))) out.add(el.id)
  }
  return out
}

/**
 * Moves every glued connector end on `page` (or only the connectors in `only`) to its site
 * (in place, on an immer draft or a plain page). An end whose element is gone comes unglued
 * and stays where it was.
 */
export function routeConnectors(page: Page, only?: ReadonlySet<string>): void {
  let byId: Map<string, CanvasElement> | undefined
  for (const el of page.elements) {
    if (el.type !== 'line' || !el.connector || (only && !only.has(el.id))) continue
    const c = el.connector
    if (!c.start && !c.end) continue
    let { start, end } = connectorEnds(el)
    // glued to top-level elements (a group's children move with the group), found by id
    byId ??= new Map(page.elements.map((e) => [e.id, e]))
    const glued = (end_: Connector['start']): Point | null => {
      const target = end_ ? byId!.get(end_.id) : undefined
      if (!target) return null
      const sites = connectionSites(target)
      return sites[end_!.site % sites.length]!
    }
    if (c.start) {
      const at = glued(c.start)
      if (at) start = at
      else delete c.start
    }
    if (c.end) {
      const at = glued(c.end)
      if (at) end = at
      else delete c.end
    }
    if (c.bend !== undefined && c.kind === 'elbow') end = keepOutside(el, start, end)
    const box = connectorBox(start, end)
    // only real changes: on an immer draft every write is a new document
    if (el.x !== box.x) el.x = box.x
    if (el.y !== box.y) el.y = box.y
    if (el.width !== box.width) el.width = box.width
    if (el.height !== box.height) el.height = box.height
    if (el.rotation) el.rotation = 0
    if (!!c.flipH !== box.flipH) c.flipH = box.flipH || undefined
    if (!!c.flipV !== box.flipV) c.flipV = box.flipV || undefined
  }
}

/**
 * A bend outside its two ends keeps its distance from the outer one when they move: a share of a
 * way that has changed would bring the line over what it runs round. In place on the
 * connector; returns the end, moved by at most a px (a share needs some way, as in PowerPoint).
 */
function keepOutside(el: LineElement, start: Point, end: Point): Point {
  const c = el.connector!
  if (c.bend! >= 0 && c.bend! <= 1) return end
  const axis = c.vertical ? 'y' : 'x'
  const was = connectorEnds(el)
  const before = c.bend! * (was.end[axis] - was.start[axis])
  const low = before < 0
  const outer = (a: number, b: number) => (low ? Math.min(a, b) : Math.max(a, b))
  const away = before - outer(0, was.end[axis] - was.start[axis])
  const way = end[axis] - start[axis]
  const lane = outer(0, way) + away
  const next = Math.abs(way) < 1 ? 1 : way
  const bend = Math.round((lane / next) * 1e4) / 1e4
  if (bend !== c.bend) c.bend = bend
  return next === way ? end : { ...end, [axis]: start[axis] + next }
}

/** The connector's path in its box's own coordinates (0,0 at the box's top left). */
export function connectorPath(el: LineElement): string {
  const { start, end } = connectorEnds(el)
  const s = { x: start.x - el.x, y: start.y - el.y }
  const e = { x: end.x - el.x, y: end.y - el.y }
  const { kind, vertical, bend = 0.5 } = el.connector!
  const share = kind === 'elbow' ? bend : 0.5
  const mid = s.x + (e.x - s.x) * share
  const midY = s.y + (e.y - s.y) * share
  const n = (v: number) => Math.round(v * 100) / 100
  switch (kind) {
    case 'elbow':
      return vertical
        ? `M${n(s.x)} ${n(s.y)}V${n(midY)}H${n(e.x)}V${n(e.y)}`
        : `M${n(s.x)} ${n(s.y)}H${n(mid)}V${n(e.y)}H${n(e.x)}`
    case 'curved':
      return vertical
        ? `M${n(s.x)} ${n(s.y)}C${n(s.x)} ${n(midY)} ${n(e.x)} ${n(midY)} ${n(e.x)} ${n(e.y)}`
        : `M${n(s.x)} ${n(s.y)}C${n(mid)} ${n(s.y)} ${n(mid)} ${n(e.y)} ${n(e.x)} ${n(e.y)}`
    default:
      return `M${n(s.x)} ${n(s.y)}L${n(e.x)} ${n(e.y)}`
  }
}

/** The direction (degrees) each end's cap points: away from the line. */
function capAngles(el: LineElement): { start: number; end: number } {
  const { start, end } = connectorEnds(el)
  if (el.connector!.kind === 'straight') {
    const a = (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI
    return { start: a + 180, end: a }
  }
  // elbow and curved connectors leave and arrive level (or upright, when vertical)
  // and an elbow that bends outside its ends turns back to the end or away from the start
  const { vertical, bend = 0.5, kind } = el.connector!
  const back = kind === 'elbow' ? { start: bend < 0, end: bend > 1 } : { start: false, end: false }
  const forward = vertical ? end.y >= start.y : end.x >= start.x
  const [ahead, behind] = vertical ? [90, 270] : [0, 180]
  return {
    start: forward !== back.start ? behind : ahead,
    end: forward !== back.end ? ahead : behind,
  }
}

/**
 * A plain (unconnected) line's end cap as SVG markup, its tip at `tip` on the line at
 * height `y`, pointing out of the line (`dir` -1 at the start, 1 at the end); `size` is
 * the cap's length and `sw` the line's width.
 */
export function lineCapSvg(
  kind: LineCap,
  tip: number,
  y: number,
  dir: -1 | 1,
  size: number,
  sw: number,
  stroke: string,
  width?: number,
): string {
  // this markup goes through {@html}: only the colour's own characters, only numbers
  const paint = stroke.replace(/["<>&]/g, '')
  sw = Number.isFinite(Number(sw)) ? Number(sw) : 1
  const s = size
  const cx = tip - (dir * s) / 2
  const back = cx - (dir * s) / 2
  switch (kind) {
    case 'arrow':
      return `<path d="M${back} ${y - (width ?? s) * 0.5}L${tip} ${y}L${back} ${y + (width ?? s) * 0.5}" fill="none" stroke="${paint}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
    case 'stealth':
      return `<path d="M${back} ${y - (width ?? s) * 0.5}L${tip} ${y}L${back} ${y + (width ?? s) * 0.5}L${tip - dir * s * 0.65} ${y}Z" fill="${paint}"/>`
    case 'diamond':
      return `<path d="M${tip - (dir * s) / 2} ${y}L${tip} ${y - (width ?? s) / 2}L${tip + (dir * s) / 2} ${y}L${tip} ${y + (width ?? s) / 2}Z" fill="${paint}"/>`
    case 'triangle':
      return `<path d="M${back} ${y - (width === undefined ? s * 0.45 : width / 2)}L${tip} ${y}L${back} ${y + (width === undefined ? s * 0.45 : width / 2)}Z" fill="${paint}"/>`
    case 'circle':
      if (width !== undefined)
        return `<ellipse cx="${tip}" cy="${y}" rx="${s / 2}" ry="${width / 2}" fill="${paint}"/>`
      return `<circle cx="${cx}" cy="${y}" r="${s * 0.4}" fill="${paint}"/>`
    case 'square':
      return `<rect x="${cx - s * 0.4}" y="${y - s * 0.4}" width="${s * 0.8}" height="${s * 0.8}" fill="${paint}"/>`
    case 'bar':
      return `<line x1="${cx}" y1="${y - s * 0.5}" x2="${cx}" y2="${y + s * 0.5}" stroke="${paint}" stroke-width="${sw}" stroke-linecap="round"/>`
    default:
      return ''
  }
}

/** An imported arrow end's size in px: PowerPoint gives a line under 2 pt the ends of a 2 pt one. */
export const capPx = (widths: number, sw: number): number => widths * Math.max(sw, 4)

/**
 * SVG markup for a connector, in its box's coordinates: the path and its end caps. A drawn
 * connector is the drawn line's pieces (utils/drawn.ts); a compound one is cut into bands
 * by a mask with the id `maskId` (utils/outline.ts).
 */
export function connectorSvg(el: LineElement, dash?: string, maskId?: string): string {
  // a number, whatever the document says: this markup goes through {@html} and exports
  const sw = Number.isFinite(Number(el.strokeWidth)) ? Number(el.strokeWidth) : 1
  const size = Math.max(sw * 3, 10)
  const { start, end } = connectorEnds(el)
  const angles = capAngles(el)
  const stroke = el.stroke.replace(/["<>&]/g, '')
  const cap = (kind: LineCap, at: Point, angle: number) => {
    if (kind === 'none') return ''
    const dimensions = at === start ? el.startCapSize : el.endCapSize
    const tip = dimensions
      ? 0
      : kind === 'bar'
        ? size / 2
        : kind === 'circle' || kind === 'square'
          ? size * 0.1
          : 0
    return `<g transform="translate(${at.x - el.x} ${at.y - el.y}) rotate(${angle})">${lineCapSvg(kind, tip, 0, 1, dimensions ? capPx(dimensions.length, sw) : size, sw, stroke, dimensions ? capPx(dimensions.width, sw) : undefined)}</g>`
  }
  const d = connectorPath(el)
  const linecap = !el.strokeDash && el.strokeStyle === 'dotted' ? 'round' : 'butt'
  const bands = maskId && !el.strokeKind && sw > 0 ? compoundBands(el.strokeCompound) : []
  const safeId = maskId?.replace(/[^\w-]/g, '')
  let path: string
  if (el.strokeKind && sw > 0)
    path = drawnSvg(
      drawnGeometry({
        id: el.id,
        kind: el.strokeKind,
        params: el.strokeParams,
        width: sw,
        d,
        dash: el.strokeStyle,
        compound: el.strokeCompound,
        rotation: el.rotation,
        passes: el.strokePasses,
      }),
      stroke,
    )
  else if (bands.length) {
    const pad = sw * 2
    path =
      `<mask id="${safeId}" maskUnits="userSpaceOnUse" x="${-pad}" y="${-pad}" width="${el.width + 2 * pad}" height="${el.height + 2 * pad}">` +
      bands
        .map(
          (b) =>
            `<path d="${d}" fill="none" stroke="${b.keep ? '#fff' : '#000'}" stroke-width="${sw * b.width}" stroke-linejoin="round" stroke-linecap="${linecap}"/>`,
        )
        .join('') +
      `</mask><path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linejoin="round" stroke-linecap="${linecap}" mask="url(#${safeId})" data-compound="${String(el.strokeCompound).replace(/\W/g, '')}"/>`
  } else
    path = `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linejoin="round" stroke-linecap="${linecap}"/>`
  return path + cap(el.startCap, start, angles.start) + cap(el.endCap, end, angles.end)
}
