// SPDX-License-Identifier: Apache-2.0
/**
 * The depth road stage kind (docs/spec/slides-stage.md, 3.3): one canvas the frame's size
 * drawing the scenery's light field with the road's camera, the slides ahead as billboards
 * in `edit` mode (their pictures from `setStageFaces`, `../faces`), stills as PNG, and the
 * billboard planes the host lays the slides out by.
 */
import { canonicalJson } from '@gladoffice/platform/canonical-json'
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { fnv1a } from '../../animation/random'
import { pictureSize } from '../../lightfield/poster'
import type { Ctx2D } from '../../lightfield/draw'
import type { RoadStage, Stage } from '../../types-stage'
import type { StageFrame, StageKindModule, StageLayer } from '../kind'
import type { Track } from '../track'
import { rememberStage } from './camera'
import { roadPlanes } from './space'
import { onStageFaces, type StageFaces } from '../faces'
import { facesAhead, paintRoad, type FacePicture } from './paint'

const loadDraw = () => import('../../lightfield/draw').then((m) => m.drawField)

const asRoad = (stage: Stage): RoadStage =>
  stage.kind === 'road' ? stage : { kind: 'road', theme: '' }

/** a still at most this many px a side is a thumbnail: drawn in the light mode */
const LIGHT_STILL = 640

function mount(host: HTMLElement, stage: Stage, track: Track, frame: StageFrame): StageLayer {
  const doc = host.ownerDocument
  const canvas = doc.createElement('canvas')
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
  canvas.setAttribute('aria-hidden', 'true')
  host.append(canvas)
  let road = asRoad(stage)
  let current = track
  rememberStage(current, road)
  let draw: Awaited<ReturnType<typeof loadDraw>> | null = null
  let lastT: number | null = null
  let faces: StageFaces | null = null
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
    })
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

  const layer: StageLayer = {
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
      rememberStage(current, road)
      paint()
    },
    destroy() {
      gone = true
      canvas.remove()
    },
  }
  onStageFaces(layer, (next) => {
    faces = next
    pictures.clear()
    paint()
  })
  return layer
}

/** stills by the stage, the stops, t and size, for the session */
const stills = new Map<string, Promise<string>>()
const MAX_STILLS = 64

async function paintStill(
  road: RoadStage,
  track: Track,
  t: number,
  size: { width: number; height: number },
): Promise<string> {
  const draw = await loadDraw()
  const px = pictureSize(size)
  const light = Math.max(size.width, size.height) <= LIGHT_STILL
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(px.width, px.height)
    paintRoad(draw, canvas.getContext('2d')!, road, track, t, px.width, px.height, { light })
    return blobToDataUrl(await canvas.convertToBlob({ type: 'image/png' }))
  }
  const canvas = document.createElement('canvas')
  canvas.width = px.width
  canvas.height = px.height
  paintRoad(draw, canvas.getContext('2d')!, road, track, t, px.width, px.height, { light })
  return canvas.toDataURL('image/png')
}

export const kind: StageKindModule = {
  mount,
  still(stage, track, t, size) {
    const road = asRoad(stage)
    rememberStage(track, road)
    const stops = track.stops.map((s) => [s.at, s.stop.bend ?? 0])
    const json = canonicalJson({ road, stops, frame: [track.width, track.height] })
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
