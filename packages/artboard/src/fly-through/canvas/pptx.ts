// SPDX-License-Identifier: Apache-2.0
/**
 * A canvas deck for PowerPoint (docs/spec/fly-through.md, 10.6): the plane's colour as every
 * slide's background, and the whole plane (cards and decorations, without lift) as one SVG
 * picture named `!!canvas-plane`, first on every slide, placed and turned by that slide's
 * camera, with Morph as the transition, so PowerPoint pans, zooms and turns it between slides.
 */
import type { ArtboardDocument, ImageElement } from '../../types'
import type { CanvasFlyThrough } from '../../types-fly-through'
import { svgDataUrl } from '../../utils/generated-icon'
import type { Track } from '../track'
import { CANVAS_DEFAULTS, cameraAt, unitPx, type Camera } from './camera'
import { canvasExtent, canvasSvg } from './paint'

/** the Morph name PowerPoint pairs the picture by */
export const CANVAS_PLANE_NAME = '!!canvas-plane'
/** the plane picture's longest side, px (its PNG fallback is drawn at twice that) */
const MAX_SIDE = 2048

/** a copy of `doc` with the plane picture on every slide of the fly-through and Morph between them */
export async function withCanvasPlane(
  doc: ArtboardDocument,
  flyThrough: CanvasFlyThrough,
  track: Track,
): Promise<ArtboardDocument> {
  const { flyThrough: _left, ...rest } = doc
  if (!track.stops.length) return rest
  const unit = unitPx(track)
  const box = canvasExtent(flyThrough, track) ?? { x: 0, y: 0, w: 1, h: 1 }
  // the picture: the plane's extent, unturned, its own px a unit each
  const flat = { ...flyThrough, depth: null }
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
  const background = flyThrough.plane ?? CANVAS_DEFAULTS.plane
  const stops = new Map(track.stops.map((s, i) => [s.id, i]))
  // the background layers flattened into each slide's background picture, at its stop (12.6)
  const layered = flyThrough.layers?.length
    ? await Promise.all(
        track.stops.map(async (_, i) =>
          svgDataUrl(
            await canvasSvg(flyThrough, track, cameraAt(flyThrough, track, i), track, track, {
              layersOnly: true,
            }),
          ),
        ),
      )
    : null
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
        backgroundImage: layered ? { src: layered[i]!, mode: 'stretch' as const } : undefined,
        elements: [picture, ...page.elements],
        transition: { effect: 'morph' as const, duration: track.stops[i]!.duration },
      }
    }),
  }
}
