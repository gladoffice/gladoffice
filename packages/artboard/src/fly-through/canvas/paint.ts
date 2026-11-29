// SPDX-License-Identifier: Apache-2.0
/**
 * What a canvas draws (docs/spec/fly-through.md, 10.4): its boards' cards and decorations as
 * boxes on the plane, shared by the live layer and the stills, and the still itself (SVG made
 * without a canvas, so the CLI makes it too).
 */
import type { CanvasDecoration, CanvasFlyThrough } from '../../types-fly-through'
import type { Track } from '../track'
import { layersPart } from '../layers/hook'
import { boardShape, shapeBox } from '../board-shape'
import {
  CANVAS_DEFAULTS,
  cameraAt,
  canvasBoards,
  nodeMatrix,
  unitPx,
  type Camera,
  type PlaneNode,
} from './camera'

/** a decoration's picture, given by the host (the editor's SVG export, or the export's data) */
export interface CanvasArt {
  /** its SVG markup, its box (plane units) as the viewBox, every id prefixed with `prefix` */
  svg(d: CanvasDecoration, prefix: string): string
  /** the font faces the decorations need, as CSS (the stills embed them) */
  css?(decorations: CanvasDecoration[]): Promise<string>
}

let art: CanvasArt | null = null
/** set how decorations are drawn (`loadFlyThroughKind`, the runtime) */
export const setCanvasArt = (next: CanvasArt | null) => void (art = next)
export const canvasArt = () => art

/** a box on the plane: a board's card or a decoration */
export interface CanvasNode {
  key: string
  node: PlaneNode
  /** the box at zoom 1, CSS px */
  width: number
  height: number
  /** a board's card: its scale is in the box's size, not in `node` */
  card?: {
    fill: string
    radius: number
    shadow: boolean
    index: number
    scale: number
    shape: 'rounded' | 'rect' | 'circle' | 'none'
    /** a camera stop's frame (the map's only, 11.2): drawn as a board of shape none */
    camera?: boolean
  }
  decoration?: CanvasDecoration
}

/**
 * the cards (the larger first, so a detail board lying on an overview board shows on it; then
 * stop order), then the decorations (a higher lift later). `every` includes the boards without
 * a card (shape none), for the map and the plane's extent.
 */
export function canvasNodes(
  flyThrough: CanvasFlyThrough,
  track: Track,
  opts: { every?: boolean } = {},
): CanvasNode[] {
  const unit = unitPx(track)
  const out: CanvasNode[] = []
  const card = flyThrough.card
  const every = !!opts.every
  for (const [index, board] of (track.scenery && !every
    ? []
    : canvasBoards(flyThrough, track)
  ).entries()) {
    // a camera stop is a framing, not a card (docs/spec/fly-through.md, 11.2)
    if (board.camera) continue
    const shape = boardShape(board.shape, card === null)
    if (shape === 'none' && !every) continue
    // a circle passes through the frame's corners: the slide is the rectangle inscribed in it
    const { width, height } = shapeBox(shape, track.width * board.scale, track.height * board.scale)
    out.push({
      key: `b:${track.stops[index]!.id}`,
      node: { x: board.x, y: board.y, rotation: board.rotation },
      width,
      height,
      card: {
        fill: board.fill ?? card?.fill ?? CANVAS_DEFAULTS.cardFill,
        radius:
          shape === 'circle'
            ? width / 2
            : shape === 'rect'
              ? 0
              : (card?.radius ?? CANVAS_DEFAULTS.cardRadius) * unit * board.scale,
        shadow: card?.shadow ?? true,
        index,
        scale: board.scale,
        shape,
      },
    })
  }
  out.sort((a, b) => b.card!.scale - a.card!.scale)
  const decorations = [...(flyThrough.decorations ?? [])].sort(
    (a, b) => (a.lift ?? 0) - (b.lift ?? 0),
  )
  for (const d of decorations) {
    const el = d.element
    out.push({
      key: `d:${el.id}`,
      node: {
        x: el.x + el.width / 2,
        y: el.y + el.height / 2,
        rotation: el.rotation ?? 0,
        lift: d.lift,
      },
      width: el.width * unit,
      height: el.height * unit,
      decoration: d,
    })
  }
  return out
}

/** The Fly-through mode map also shows each camera stop's frame. */
export function canvasMapNodes(flyThrough: CanvasFlyThrough, track: Track): CanvasNode[] {
  const out = canvasNodes(flyThrough, track, { every: true })
  for (const [index, board] of canvasBoards(flyThrough, track).entries())
    if (board.camera)
      out.push({
        key: `b:${track.stops[index]!.id}`,
        node: { x: board.x, y: board.y, rotation: board.rotation },
        width: track.width * board.scale,
        height: track.height * board.scale,
        card: {
          fill: 'transparent',
          radius: 0,
          shadow: false,
          index,
          scale: board.scale,
          shape: 'none',
          camera: true,
        },
      })
  return out
}

/** the plane's extent in units: every board and decoration, turned, with a margin */
export function canvasExtent(flyThrough: CanvasFlyThrough, track: Track) {
  const unit = unitPx(track)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  // the boards count with or without their cards
  for (const box of canvasNodes(flyThrough, track, { every: true })) {
    const w = box.width / unit / 2
    const h = box.height / unit / 2
    const a = ((box.node.rotation ?? 0) * Math.PI) / 180
    const rx = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))
    const ry = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))
    x0 = Math.min(x0, box.node.x - rx)
    x1 = Math.max(x1, box.node.x + rx)
    y0 = Math.min(y0, box.node.y - ry)
    y1 = Math.max(y1, box.node.y + ry)
  }
  if (!Number.isFinite(x0)) return null
  const m = 0.05 * Math.max(x1 - x0, y1 - y0)
  return { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m }
}

/** a lifted box's shadow (offset, blur in its own px), or null */
export function liftShadow(cam: Camera, lift: number | undefined, light: boolean) {
  if (!cam.perspective || light || !lift) return null
  const k = lift * cam.unit
  return { dy: 0.06 * k, blur: 0.12 * k }
}

/** a board card's shadow in its own px */
export const cardShadow = (unit: number) => ({ dy: 8 * unit, blur: 40 * unit })

const n = (v: number) => String(Math.round(v * 100) / 100)
const esc = (s: string) => s.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`)

/** a decoration's id prefix (its defs never clash with another's) */
export const artPrefix = (d: CanvasDecoration) => `cd-${d.element.id.replace(/[^\w-]/g, '_')}-`

/** the still at t: SVG markup the frame's size */
export const canvasStillSvg = (
  flyThrough: CanvasFlyThrough,
  track: Track,
  t: number,
  size: { width: number; height: number },
  light: boolean,
): Promise<string> =>
  canvasSvg(flyThrough, track, cameraAt(flyThrough, track, t, { light }), track, size, { light })

/**
 * The plane under a camera as SVG: `frame` the picture's own px (its viewBox), `size` its
 * width and height; `plane: false` leaves the plane's colour out (PowerPoint's plane picture)
 */
export async function canvasSvg(
  flyThrough: CanvasFlyThrough,
  track: Track,
  cam: Camera,
  frame: { width: number; height: number },
  size: { width: number; height: number },
  {
    light = false,
    plane = true,
    layersOnly = false,
  }: { light?: boolean; plane?: boolean; layersOnly?: boolean } = {},
): Promise<string> {
  const defs: string[] = []
  const body: string[] = []
  const draw = art
  // the background layers, under the cards and over the decorations (12.3)
  const part = layersPart()
  const placed =
    plane && part ? part.canvasLayers(flyThrough, track, (t) => cameraAt(flyThrough, track, t)) : []
  const ids = part && new part.StripIds('cl')
  const cam0 = cameraAt(flyThrough, track, 0, { light })
  const mats = placed.map((p) =>
    light ? part!.IDENTITY : part!.canvasLayerMatrix(cam, cam0, p.depth, track),
  )
  const k = frame.width / track.width
  const layerAt = (front: boolean) => {
    const markup = part && ids ? part.layersMarkup(placed, mats, ids, track.height, front) : ''
    return markup ? `<g transform="scale(${n(k)})">${markup}</g>` : ''
  }
  if (plane) body.push(layerAt(false))
  // the background layers alone: PowerPoint's slide backgrounds under the plane picture
  for (const [i, box] of layersOnly ? [] : canvasNodes(flyThrough, track).entries()) {
    const m = nodeMatrix(cam, box.node, box, frame)
    const at = `transform="matrix(${m.map(n).join(' ')})"`
    if (box.card) {
      let filter = ''
      if (box.card.shadow && !light) {
        const s = cardShadow(cam.unit * box.card.scale)
        defs.push(shadowFilter(`cs${i}`, s.dy, s.blur, 0.18))
        filter = ` filter="url(#cs${i})"`
      }
      body.push(
        `<rect ${at} width="${n(box.width)}" height="${n(box.height)}" rx="${n(box.card.radius)}" fill="${esc(box.card.fill)}"${filter}/>`,
      )
      continue
    }
    const d = box.decoration!
    const markup = draw?.svg(d, artPrefix(d)) ?? ''
    if (!markup) continue
    const shadow = liftShadow(cam, d.lift, light)
    let filter = ''
    if (shadow) {
      defs.push(shadowFilter(`ds${i}`, shadow.dy, shadow.blur, 0.28))
      filter = ` filter="url(#ds${i})"`
    }
    body.push(`<g ${at}${filter}>${sizedSvg(markup, box.width, box.height)}</g>`)
  }
  if (plane) body.push(layerAt(true))
  const css =
    draw?.css && flyThrough.decorations?.length ? await draw.css(flyThrough.decorations) : ''
  const style = css ? `<style>${css}</style>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${n(frame.width)} ${n(frame.height)}" width="${n(size.width)}" height="${n(size.height)}" overflow="hidden"><defs>${style}${defs.join('')}${ids?.defs() ?? ''}</defs>${plane ? `<rect width="100%" height="100%" fill="${esc(flyThrough.plane ?? CANVAS_DEFAULTS.plane)}"/>` : ''}${body.join('')}</svg>`
}

/** the markup's root sized to its box (its viewBox stays), drawn unclipped */
export const sizedSvg = (svg: string, width: number, height: number) =>
  svg.replace(
    /^\s*<svg\b([^>]*)>/,
    (_, attrs: string) =>
      `<svg${attrs.replace(/\s(width|height|overflow)="[^"]*"/g, '')} width="${n(width)}" height="${n(height)}" preserveAspectRatio="none" overflow="visible">`,
  )

const shadowFilter = (id: string, dy: number, blur: number, opacity: number) =>
  `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="${n(dy)}" stdDeviation="${n(blur / 2)}" flood-color="#000" flood-opacity="${opacity}"/></filter>`
