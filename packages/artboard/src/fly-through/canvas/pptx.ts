// SPDX-License-Identifier: Apache-2.0
/**
 * A canvas deck for PowerPoint (docs/spec/fly-through.md, 10.6): the plane's colour as every
 * slide's background, and the whole plane (cards and decorations, without lift) as one SVG
 * picture named `!!canvas-plane`, first on every slide, placed and turned by that slide's
 * camera, with Morph as the transition, so PowerPoint pans, zooms and turns it between slides.
 * Each other board's slide is a picture over the plane, paired by Morph (11.4).
 */
import type { ArtboardDocument } from '../../types'
import type { CanvasFlyThrough } from '../../types-fly-through'
import { createImage } from '../../utils/factory'
import { svgDataUrl } from '../../utils/generated-icon'
import type { Track } from '../track'
import {
  CANVAS_DEFAULTS,
  cameraAt,
  canvasBoards,
  place,
  unitPx,
  type Camera,
  type PlaneNode,
} from './camera'
import { canvasExtent, canvasSvg } from './paint'

/** the Morph names PowerPoint pairs the pictures by */
export const CANVAS_PLANE_NAME = '!!canvas-plane'
const CANVAS_FACE_PREFIX = '!!canvas-face-'
/** the plane picture's longest side, px (its PNG fallback is drawn at twice that) */
const MAX_SIDE = 2048

/** A box in plane units, positioned on the slide under its flat camera. */
function pictureBox(
  camera: Camera,
  frame: { width: number; height: number },
  node: PlaneNode,
  box: { width: number; height: number },
) {
  const at = place(camera, node)
  const scale = at.scale * camera.unit
  const width = box.width * scale
  const height = box.height * scale
  return {
    x: (frame.width - width) / 2 + at.x,
    y: (frame.height - height) / 2 + at.y,
    width,
    height,
    rotation: at.rotation,
  }
}

async function canvasFaces(doc: ArtboardDocument, flyThrough: CanvasFlyThrough, track: Track) {
  if (typeof document === 'undefined') return []
  const { slideFace } = await import('../slide-faces')
  const faces = await Promise.all(
    canvasBoards(flyThrough, track).map(async (board, i) => {
      if (board.camera) return null
      const { id, stop } = track.stops[i]!
      const src = await slideFace(doc, id, { scale: 1, reveal: stop.reveal ? 0 : undefined })
      return src ? { id, board, src } : null
    }),
  )
  return faces.filter((face) => face !== null)
}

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
  const faces = await canvasFaces(doc, flat, track)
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
      const picture = createImage({
        id: `canvas-plane-${page.id}`,
        name: CANVAS_PLANE_NAME,
        src,
        reveal: false,
        ...pictureBox(at, track, cam, { width: box.w, height: box.h }),
      })
      const boards = faces
        .filter(({ id }) => id !== page.id)
        .map(({ id, board, src }) =>
          createImage({
            id: `canvas-face-${id}-${page.id}`,
            name: CANVAS_FACE_PREFIX + id,
            src,
            reveal: false,
            ...pictureBox(at, track, board, track),
          }),
        )
      const { transition: _own, ...base } = page
      return {
        ...base,
        background,
        backgroundImage: layered ? { src: layered[i]!, mode: 'stretch' as const } : undefined,
        elements: [picture, ...boards, ...page.elements],
        transition: { effect: 'morph' as const, duration: track.stops[i]!.duration },
      }
    }),
  }
}
