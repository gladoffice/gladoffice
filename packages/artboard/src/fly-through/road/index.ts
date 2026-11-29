// SPDX-License-Identifier: Apache-2.0
/**
 * The depth road fly-through kind (docs/spec/fly-through.md, 3.3): one canvas the frame's size
 * drawing the scenery's light field with the road's camera, the slides ahead as billboards
 * in `edit` mode (their pictures from `setFlyThroughFaces`, `../faces`), stills as PNG, and the
 * billboard planes the host lays the slides out by.
 */
import { canonicalJson } from '@gladoffice/platform/canonical-json'
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { fnv1a } from '../../animation/random'
import { pictureSize } from '../../lightfield/poster'
import type { Ctx2D } from '../../lightfield/draw'
import type { RoadFlyThrough, FlyThrough } from '../../types-fly-through'
import type { FlyThroughFrame, FlyThroughKindModule, FlyThroughLayer } from '../kind'
import type { Track } from '../track'
import { rememberFlyThrough } from './camera'
import { roadLayers, roadPlanes } from './space'
import { layersPart } from '../layers/hook'
import { drawnLayers } from '../layers/fit'
import type { PlacedLayer } from '../layers/place'
import { hasBackdrop, paintOverBackdrop, stillCanvas } from '../space/back'
import { onFlyThroughFaces, type FlyThroughFaces } from '../faces'
import { facesAhead, paintRoad, type FacePicture } from './paint'

const loadDraw = () => import('../../lightfield/draw').then((m) => m.drawField)

const asRoad = (flyThrough: FlyThrough): RoadFlyThrough =>
  flyThrough.kind === 'road' ? flyThrough : { kind: 'road', theme: '' }

/** a still at most this many px a side is a thumbnail: drawn in the light mode */
const LIGHT_STILL = 640

function mount(
  host: HTMLElement,
  flyThrough: FlyThrough,
  track: Track,
  frame: FlyThroughFrame,
): FlyThroughLayer {
  const doc = host.ownerDocument
  const canvas = doc.createElement('canvas')
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
  canvas.setAttribute('aria-hidden', 'true')
  // the background layers (12.3): the backdrop under the scenery, the others over it
  // only where the layers' code is (the hook)
  const part = layersPart()
  const boxes = part ? [part.layerBox(doc), part.layerBox(doc), part.layerBox(doc)] : []
  if (part) host.append(boxes[0]!, canvas, boxes[1]!, boxes[2]!)
  else host.append(canvas)
  let road = asRoad(flyThrough)
  let current = track
  rememberFlyThrough(current, road)
  let backLayers: { draw(t: number): void } | null = null
  const buildLayers = () => {
    if (!part) return
    const { placed, at } = roadLayers(current, road)
    part.fillLayerBoxes(boxes, part.spaceGroups(placed), current)
    backLayers = part.bindLayers(
      host,
      placed,
      part.perT(placed, (t) => at(t, frame.light)),
    )
  }
  buildLayers()
  let draw: Awaited<ReturnType<typeof loadDraw>> | null = null
  let lastT: number | null = null
  let faces: FlyThroughFaces | null = null
  /** the pictures asked for, by stop index (a promise while it loads) */
  const pictures = new Map<number, FacePicture | null | Promise<void>>()
  let gone = false

  const size = (width: number, height: number) => {
    const ratio = doc.defaultView?.devicePixelRatio ?? 1
    const px = pictureSize({ width, height }, ratio)
    canvas.width = px.width
    canvas.height = px.height
  }
  size(frame.width, frame.height)

  const paint = () => {
    const ctx = canvas.getContext('2d') as Ctx2D | null
    if (!draw || !ctx || lastT === null || gone) return
    const shown = new Map<number, FacePicture>()
    if (frame.mode === 'edit')
      for (const i of facesAhead(current, lastT, frame.light)) {
        const pic = pictures.get(i)
        if (pic && !(pic instanceof Promise)) shown.set(i, pic)
        else if (pic === undefined) ask(i)
      }
    paintRoad(draw, ctx, road, current, lastT, canvas.width, canvas.height, {
      light: frame.light,
      faces: shown,
      noSky: hasBackdrop({ layers: drawnLayers(road) }),
    })
    backLayers?.draw(lastT)
  }

  /** ask the host for stop i's picture, then draw again */
  const ask = (i: number) => {
    if (!faces) return
    const asked = faces
    const job = asked(i)
      .then(
        (url) =>
          new Promise<FacePicture | null>((resolve) => {
            if (!url) return resolve(null)
            const img = new Image()
            img.onload = () => resolve(img)
            img.onerror = () => resolve(null)
            img.src = url
          }),
      )
      .catch(() => null)
      .then((pic) => {
        // a newer callback started over
        if (faces !== asked) return
        pictures.set(i, pic)
        paint()
      })
    pictures.set(i, job)
  }

  const ready = loadDraw().then((d) => {
    draw = d
    paint()
  })

  const layer: FlyThroughLayer = {
    ready,
    draw(t) {
      lastT = frame.reduced ? Math.round(t) : t
      paint()
    },
    resize(width, height) {
      frame = { ...frame, width, height }
      size(width, height)
      paint()
    },
    update(next, nextTrack) {
      road = asRoad(next)
      current = nextTrack
      rememberFlyThrough(current, road)
      buildLayers()
      paint()
    },
    destroy() {
      gone = true
      canvas.remove()
      for (const box of boxes) box.remove()
    },
  }
  onFlyThroughFaces(layer, (next) => {
    faces = next
    pictures.clear()
    paint()
  })
  return layer
}

/** stills by the fly-through, the stops, t and size, for the session */
const stills = new Map<string, Promise<string>>()
const MAX_STILLS = 64

async function paintStill(
  road: RoadFlyThrough,
  track: Track,
  t: number,
  size: { width: number; height: number },
): Promise<string> {
  const draw = await loadDraw()
  const px = pictureSize(size)
  const light = Math.max(size.width, size.height) <= LIGHT_STILL
  const canvas = stillCanvas(px)
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
  // the backdrop, the scenery, the other layers (12.3)
  const { placed, at } = roadLayers(track, road)
  const mats = at(t, light)
  const k = px.width / track.width
  const some = async (keep: (p: PlacedLayer) => boolean) => {
    const is = placed.flatMap((p, i) => (keep(p) ? [i] : []))
    // `placed` is empty without the layers' code
    return layersPart()?.drawLayers(
      ctx,
      is.map((i) => placed[i]!),
      is.map((i) => mats[i]!),
      k,
      track.height,
    )
  }
  await some((p) => p.depth === 0)
  const backdrop = hasBackdrop({ layers: drawnLayers(road) })
  paintOverBackdrop(ctx as unknown as Ctx2D, px, backdrop, (c) =>
    paintRoad(draw, c, road, track, t, px.width, px.height, { light, noSky: backdrop }),
  )
  await some((p) => p.depth > 0)
  return 'toDataURL' in canvas
    ? canvas.toDataURL('image/png')
    : blobToDataUrl(await canvas.convertToBlob({ type: 'image/png' }))
}

export const kind: FlyThroughKindModule = {
  mount,
  still(flyThrough, track, t, size) {
    const road = asRoad(flyThrough)
    rememberFlyThrough(track, road)
    const stops = track.stops.map((s) => [s.at, s.stop.bend ?? 0])
    const json = canonicalJson({
      road,
      stops,
      ...(track.scenery ? { scenery: true } : {}),
      frame: [track.width, track.height],
    })
    const key = `${fnv1a(json).toString(36)}.${json.length}|${t}|${size.width}x${size.height}`
    let still = stills.get(key)
    if (!still) {
      if (stills.size >= MAX_STILLS) stills.delete(stills.keys().next().value!)
      still = paintStill(road, track, t, size)
      // a failed drawing is tried again next time
      still.catch(() => stills.delete(key))
      stills.set(key, still)
    }
    return still
  },
  planes: (track, t) => roadPlanes(track, t),
}
