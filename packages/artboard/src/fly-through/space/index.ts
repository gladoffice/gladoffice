// SPDX-License-Identifier: Apache-2.0
/**
 * The space fly-through kind (docs/spec/fly-through.md, 9): a canvas for the environment's light
 * field, the other boards as pictures in `edit` mode (their pictures from `setFlyThroughFaces`),
 * stills as PNG, and the planes the host lays the slides out by.
 */
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { pictureSize } from '../../lightfield/poster'
import type { Ctx2D } from '../../lightfield/draw'
import type { SpaceFlyThrough, FlyThrough } from '../../types-fly-through'
import { onFlyThroughFaces, type FlyThroughFaces } from '../faces'
import type { FlyThroughFrame, FlyThroughKindModule, FlyThroughLayer } from '../kind'
import type { Track } from '../track'
import { spaceNeedsGl } from './needs'
import { hasField, paintSpace } from './paint'
import { rememberSpace, spacePlanes, spaceUnitPx } from './planes'
import { boardShape, shapeBox } from '../board-shape'
import type { BodyMaps } from './scenery'
import type { SpaceGl } from './webgl'
import { layersPart } from '../layers/hook'
import type { PlacedLayer } from '../layers/place'
import { hasBackdrop, paintOverBackdrop, spaceLayers, standingMatrices, stillCanvas } from './back'
import { drawnLayers } from '../layers/fit'

const loadDraw = () => import('../../lightfield/draw').then((m) => m.drawField)

type LoadGl = () => Promise<typeof import('./webgl')>
type LoadMaps = () => Promise<BodyMaps>
/**
 * The WebGL part (three.js), given by the host: the editor's `loadFlyThroughKind` imports it on
 * use, `fly-through-space-3d.js` bundles it, `fly-through-space.js` has none (its fly-throughs need none).
 * `maps`: the bodies' pictures where a frame brings none (the editor's own; an export's
 * frame carries its copies, `FlyThroughFrame.assets`).
 */
let loadGl: LoadGl | null = null
let loadMaps: LoadMaps = async () => ({})
export function setSpaceGl(load: LoadGl, maps?: LoadMaps): void {
  loadGl = load
  if (maps) loadMaps = maps
}

/** the fly-through as a space, with only the layers a space draws (standing ones, 12.1) */
const asSpace = (flyThrough: FlyThrough): SpaceFlyThrough =>
  flyThrough.kind !== 'space'
    ? { kind: 'space' }
    : flyThrough.layers
      ? { ...flyThrough, layers: drawnLayers(flyThrough) }
      : flyThrough

/** the fly-through the 3D scene draws: under background layers, no sky dome (the layers are the sky) */
const glFlyThrough = (flyThrough: SpaceFlyThrough): SpaceFlyThrough =>
  flyThrough.layers?.length && flyThrough.environment?.sky
    ? { ...flyThrough, environment: { ...flyThrough.environment, sky: undefined } }
    : flyThrough

/** a still at most this many px a side is a thumbnail: drawn in the light mode */
const LIGHT_STILL = 640
/** the other boards an edit-mode picture shows at most (light: 2) */
const FACES = 6

const FILL = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'

function mount(
  host: HTMLElement,
  flyThrough: FlyThrough,
  track: Track,
  frame: FlyThroughFrame,
): FlyThroughLayer {
  const doc = host.ownerDocument
  const canvas = doc.createElement('canvas')
  canvas.style.cssText = FILL
  canvas.setAttribute('aria-hidden', 'true')
  /** the WebGL canvas goes between the field and the boards */
  const glBox = doc.createElement('div')
  glBox.style.cssText = FILL
  const boards = doc.createElement('div')
  boards.style.cssText = `${FILL};overflow:hidden`
  boards.setAttribute('aria-hidden', 'true')
  // the background layers (12.3): the backdrop under the field, the other back ones over it,
  // the front ones over the boards' cards; only where the layers' code is (the hook)
  const part = layersPart()
  const layerBoxes = part ? [part.layerBox(doc), part.layerBox(doc), part.layerBox(doc)] : []
  if (part) host.append(layerBoxes[0]!, canvas, layerBoxes[1]!, glBox, boards, layerBoxes[2]!)
  else host.append(canvas, glBox, boards)
  let space = asSpace(flyThrough)
  let backLayers: { draw(t: number): void } | null = null
  const buildLayers = () => {
    if (!part) return
    const placed = spaceLayers(space, current)
    part.fillLayerBoxes(layerBoxes, part.spaceGroups(placed), current)
    const mats = standingMatrices(placed)
    backLayers = part.bindLayers(
      host,
      placed,
      part.perT(placed, () => mats),
    )
  }
  let gl: SpaceGl | null = null
  let glStarting: Promise<void> | null = null
  let current = track
  rememberSpace(current, space)
  buildLayers()
  let draw: Awaited<ReturnType<typeof loadDraw>> | null = null
  let lastT: number | null = null
  let faces: FlyThroughFaces | null = null
  /** the pictures asked for, by stop index (null: none; a promise while it loads) */
  const pictures = new Map<number, string | null | Promise<void>>()
  let gone = false

  const size = (width: number, height: number) => {
    const ratio = frame.light ? 1 : (doc.defaultView?.devicePixelRatio ?? 1)
    const px = pictureSize({ width, height }, ratio)
    canvas.width = px.width
    canvas.height = px.height
  }
  size(frame.width, frame.height)

  /** a direct jump's view of the track while one plays (11.1) */
  let jump: Track | undefined
  const paint = () => {
    if (gone || lastT === null) return
    const ctx = canvas.getContext('2d') as Ctx2D | null
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      if (draw && hasField(space))
        paintSpace(draw, ctx, space, jump ?? current, lastT, canvas.width, canvas.height, {
          light: frame.light,
          noSky: hasBackdrop(space),
        })
    }
    gl?.draw(lastT, { still: frame.reduced, jump })
    placeBoards()
    backLayers?.draw(lastT)
  }

  /** start (or drop) the WebGL part as the fly-through needs it */
  const syncGl = (): Promise<void> => {
    if (!spaceNeedsGl(space) || !loadGl) {
      gl?.dispose()
      gl = null
      return Promise.resolve()
    }
    if (gl) return gl.update(glFlyThrough(space), current).then(paint)
    const gl3d = loadGl
    glStarting ??= Promise.all([gl3d(), frame.assets ?? loadMaps()])
      .then(([m, maps]) =>
        m.spaceGl(glBox, glFlyThrough(space), current, frame, {
          pixelRatio: frame.light ? 1 : Math.min(2, doc.defaultView?.devicePixelRatio ?? 1),
          light: frame.light,
          maps,
        }),
      )
      .then((made) => {
        if (gone) return made.dispose()
        gl = made
        paint()
      })
      // no WebGL here: the field alone
      .catch(() => {})
      .finally(() => (glStarting = null))
    return glStarting
  }

  /** edit mode: the other boards in view as pictures, where the show would lay them out */
  const placeBoards = () => {
    if (current.scenery) return boards.replaceChildren()
    const shown: HTMLElement[] = []
    // the boards' cards, where a stop sets a shape (9.1), behind their slides
    if (lastT !== null)
      for (const shot of spacePlanes(current, lastT, space)) {
        // a camera stop has no board: no card, as shape none (11.2)
        const own = current.stops[shot.index]?.stop
        const shape = own?.camera ? 'none' : boardShape(own?.shape, true)
        if (shape === 'none') continue
        const { width, height } = shapeBox(shape, frame.width, frame.height)
        const card = doc.createElement('div')
        card.dataset.boardCard = shape
        const radius =
          shape === 'circle' ? '50%' : shape === 'rect' ? '0' : `${24 * spaceUnitPx(current)}px`
        Object.assign(card.style, {
          position: 'absolute',
          left: `${(frame.width - width) / 2}px`,
          top: `${(frame.height - height) / 2}px`,
          width: `${width}px`,
          height: `${height}px`,
          background: '#fff',
          borderRadius: radius,
          transformOrigin: '50% 50%',
          transform: shot.transform,
          opacity: String(shot.opacity),
          zIndex: String(2 * shot.z - 1),
        })
        shown.push(card)
      }
    if (frame.mode === 'edit' && faces && lastT !== null) {
      const here = Math.round(lastT)
      const shots = spacePlanes(current, lastT, space)
        .filter((s) => s.index !== here)
        .slice(-(frame.light ? 2 : FACES))
      for (const shot of shots) {
        const pic = pictures.get(shot.index)
        if (pic === undefined) ask(shot.index)
        if (typeof pic !== 'string') continue
        const img = doc.createElement('img')
        img.src = pic
        img.alt = ''
        img.style.cssText =
          `position:absolute;left:0;top:0;width:${frame.width}px;height:${frame.height}px;` +
          `transform-origin:50% 50%;transform:${shot.transform};opacity:${shot.opacity};z-index:${2 * shot.z}`
        shown.push(img)
      }
    }
    boards.replaceChildren(...shown)
  }

  /** ask the host for stop i's picture, then place the boards again */
  const ask = (i: number) => {
    if (!faces) return
    const asked = faces
    const job = asked(i)
      .catch(() => null)
      .then((url) => {
        // a newer callback started over
        if (faces !== asked) return
        pictures.set(i, url)
        paint()
      })
    pictures.set(i, job)
  }

  const ready = Promise.all([
    loadDraw().then((d) => {
      draw = d
      paint()
    }),
    syncGl(),
  ]).then(() => {})

  const layer: FlyThroughLayer = {
    ready,
    draw(t, _moving, jumpView) {
      lastT = frame.reduced ? Math.round(t) : t
      jump = frame.reduced ? undefined : jumpView
      paint()
    },
    resize(width, height) {
      frame = { ...frame, width, height }
      size(width, height)
      paint()
    },
    update(next, nextTrack) {
      space = asSpace(next)
      current = nextTrack
      rememberSpace(current, space)
      buildLayers()
      paint()
      void syncGl()
    },
    destroy() {
      gone = true
      gl?.dispose()
      gl = null
      canvas.remove()
      glBox.remove()
      boards.remove()
      for (const svg of layerBoxes) svg.remove()
    },
  }
  onFlyThroughFaces(layer, (next) => {
    faces = next
    pictures.clear()
    paint()
  })
  return layer
}

/** a PNG of the space's light field at t (transparent without one) */
async function still(
  flyThrough: FlyThrough,
  track: Track,
  t: number,
  size: { width: number; height: number },
): Promise<string> {
  const space = asSpace(flyThrough)
  rememberSpace(track, space)
  const draw = await loadDraw()
  const px = pictureSize(size)
  const light = Math.max(size.width, size.height) <= LIGHT_STILL
  const canvas = stillCanvas(px)
  const ctx = canvas.getContext('2d') as Ctx2D
  // the background layers (12.3): the backdrop, the field, the other back ones, the 3D scene, the front ones
  const placed = spaceLayers(space, track)
  const mats = standingMatrices(placed)
  const layersOf = async (keep: (p: PlacedLayer) => boolean) => {
    const at = placed.flatMap((p, i) => (keep(p) ? [i] : []))
    const k = px.width / track.width
    // `placed` is empty without the layers' code
    return layersPart()?.drawLayers(
      ctx as CanvasRenderingContext2D,
      at.map((i) => placed[i]!),
      at.map((i) => mats[i]!),
      k,
      track.height,
    )
  }
  await layersOf((p) => p.depth === 0)
  const backdrop = hasBackdrop(space)
  paintOverBackdrop(ctx, px, backdrop, (c) =>
    paintSpace(draw, c, space, track, t, px.width, px.height, { light, noSky: backdrop }),
  )
  await layersOf((p) => p.depth > 0 && !p.front)
  if (spaceNeedsGl(space) && loadGl && typeof document !== 'undefined') {
    // the 3D scene drawn once off the page, over the field
    const box = document.createElement('div')
    try {
      const [m, maps] = await Promise.all([loadGl(), loadMaps()])
      const gl = await m.spaceGl(box, glFlyThrough(space), track, px, {
        pixelRatio: 1,
        light,
        maps,
      })
      gl.draw(t)
      ctx.drawImage(gl.canvas, 0, 0, px.width, px.height)
      gl.dispose()
    } catch {
      // no WebGL here: the field alone
    }
  }
  // at a stop, its board's card fills the frame (a circle's passes its corners, 9.1)
  const at = Math.round(t)
  const stop = track.stops[at]?.stop
  const shape =
    !track.scenery && Math.abs(t - at) < 1e-6 && !stop?.camera
      ? boardShape(stop?.shape, true)
      : 'none'
  if (shape !== 'none') {
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    const r = shape === 'rounded' ? 24 * (px.height / 1080) : 0
    ctx.roundRect(0, 0, px.width, px.height, r)
    ctx.fill()
  }
  await layersOf((p) => p.front)
  return 'toDataURL' in canvas
    ? canvas.toDataURL('image/png')
    : blobToDataUrl(await canvas.convertToBlob({ type: 'image/png' }))
}

export const kind: FlyThroughKindModule = {
  mount,
  still,
  planes: (track, t) => spacePlanes(track, t),
}
