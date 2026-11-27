// SPDX-License-Identifier: Apache-2.0
/**
 * A canvas deck for PowerPoint (docs/spec/slides-stage.md, 10.6): the plane's colour as every
 * slide's background, and the whole plane (cards and decorations, without lift) as one SVG
 * picture named `!!canvas-plane`, first on every slide, placed and turned by that slide's
 * camera, with Morph as the transition, so PowerPoint pans, zooms and turns it between slides.
 */
import type { ArtboardDocument, ImageElement } from '../../types'
import type { CanvasStage } from '../../types-stage'
import { svgDataUrl } from '../../utils/generated-icon'
import type { Track } from '../track'
import { CANVAS_DEFAULTS, cameraAt, unitPx, type Camera } from './camera'
import { canvasNodes, canvasSvg } from './paint'

/** the Morph name PowerPoint pairs the picture by */
export const CANVAS_PLANE_NAME = '!!canvas-plane'
/** the plane picture's longest side, px (its PNG fallback is drawn at twice that) */
const MAX_SIDE = 2048

/** the plane's extent in units: every card and decoration, turned, with a margin */
function extent(stage: CanvasStage, track: Track) {
  const unit = unitPx(track)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const box of canvasNodes(stage, track)) {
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

/** a copy of `doc` with the plane picture on every slide of the stage and Morph between them */
export async function withCanvasPlane(
  doc: ArtboardDocument,
  stage: CanvasStage,
  track: Track,
): Promise<ArtboardDocument> {
  const { stage: _left, ...rest } = doc
  if (!track.stops.length) return rest
  const unit = unitPx(track)
  const box = extent(stage, track) ?? { x: 0, y: 0, w: 1, h: 1 }
  // the picture: the plane's extent, unturned, its own px a unit each
  const flat = { ...stage, depth: null }
  const cam: Camera = {
    x: box.x + box.w / 2,
    y: box.y + box.h / 2,
    rotation: 0,
    zoom: 1 / unit,
    tiltX: 0,
    tiltY: 0,
    perspective: 0,
    unit,
  }
  const k = MAX_SIDE / Math.max(box.w, box.h)
  const svg = await canvasSvg(
    flat,
    track,
    cam,
    { width: box.w, height: box.h },
    {
      width: box.w * k,
      height: box.h * k,
    },
    { plane: false },
  )
  const src = svgDataUrl(svg)
  const background = stage.plane ?? CANVAS_DEFAULTS.plane
  const stops = new Map(track.stops.map((s, i) => [s.id, i]))
  return {
    ...rest,
    pages: doc.pages.map((page) => {
      const i = stops.get(page.id)
      if (i === undefined) return page
      const at = cameraAt(flat, track, i)
      const z = at.zoom * unit
      const dx = cam.x - at.x
      const dy = cam.y - at.y
      const r = (-at.rotation * Math.PI) / 180
      const cx = track.width / 2 + z * (dx * Math.cos(r) - dy * Math.sin(r))
      const cy = track.height / 2 + z * (dx * Math.sin(r) + dy * Math.cos(r))
      const w = box.w * z
      const h = box.h * z
      const picture = {
        id: `canvas-plane-${page.id}`,
        type: 'image',
        name: CANVAS_PLANE_NAME,
        src,
        x: cx - w / 2,
        y: cy - h / 2,
        width: w,
        height: h,
        rotation: -at.rotation,
      } as ImageElement
      const { transition: _own, ...base } = page
      return {
        ...base,
        background,
        backgroundImage: undefined,
        elements: [picture, ...page.elements],
        transition: { effect: 'morph' as const, duration: track.stops[i]!.duration },
      }
    }),
  }
}
