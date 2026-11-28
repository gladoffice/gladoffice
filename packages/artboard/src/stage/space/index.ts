// SPDX-License-Identifier: Apache-2.0
/**
 * The space stage kind (docs/spec/slides-stage.md, 9): a canvas for the environment's light
 * field, the other boards as pictures in `edit` mode (their pictures from `setStageFaces`),
 * stills as PNG, and the planes the host lays the slides out by.
 */
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { pictureSize } from '../../lightfield/poster'
import type { Ctx2D } from '../../lightfield/draw'
import type { SpaceStage, Stage } from '../../types-stage'
import { onStageFaces, type StageFaces } from '../faces'
import type { StageFrame, StageKindModule, StageLayer } from '../kind'
import type { Track } from '../track'
import { spaceNeedsGl } from './needs'
import { hasField, paintSpace } from './paint'
import { rememberSpace, spacePlanes } from './planes'
import type { BodyMaps } from './scenery'
import type { SpaceGl } from './webgl'

const loadDraw = () => import('../../lightfield/draw').then((m) => m.drawField)

type LoadGl = () => Promise<typeof import('./webgl')>
type LoadMaps = () => Promise<BodyMaps>
/**
 * The WebGL part (three.js), given by the host: the editor's `loadStageKind` imports it on
 * use, `stage-space-3d.js` bundles it, `stage-space.js` has none (its stages need none).
 * `maps`: the bodies' pictures where a frame brings none (the editor's own; an export's
 * frame carries its copies, `StageFrame.assets`).
 */
let loadGl: LoadGl | null = null
let loadMaps: LoadMaps = async () => ({})
export function setSpaceGl(load: LoadGl, maps?: LoadMaps): void {
  loadGl = load
  if (maps) loadMaps = maps
}

const asSpace = (stage: Stage): SpaceStage => (stage.kind === 'space' ? stage : { kind: 'space' })

/** a still at most this many px a side is a thumbnail: drawn in the light mode */
const LIGHT_STILL = 640
/** the other boards an edit-mode picture shows at most (light: 2) */
const FACES = 6

const FILL = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'

function mount(host: HTMLElement, stage: Stage, track: Track, frame: StageFrame): StageLayer {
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
  host.append(canvas, glBox, boards)
  let space = asSpace(stage)
  let gl: SpaceGl | null = null
  let glStarting: Promise<void> | null = null
  let current = track
  rememberSpace(current, space)
  let draw: Awaited<ReturnType<typeof loadDraw>> | null = null
  let lastT: number | null = null
  let faces: StageFaces | null = null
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
        })
    }
    gl?.draw(lastT, { still: frame.reduced, jump })
    placeBoards()
  }

  /** start (or drop) the WebGL part as the stage needs it */
  const syncGl = (): Promise<void> => {
    if (!spaceNeedsGl(space) || !loadGl) {
      gl?.dispose()
      gl = null
      return Promise.resolve()
    }
    if (gl) return gl.update(space, current).then(paint)
    const gl3d = loadGl
    glStarting ??= Promise.all([gl3d(), frame.assets ?? loadMaps()])
      .then(([m, maps]) =>
        m.spaceGl(glBox, space, current, frame, {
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
    const shown: HTMLImageElement[] = []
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
          `transform-origin:50% 50%;transform:${shot.transform};opacity:${shot.opacity};z-index:${shot.z}`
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

  const layer: StageLayer = {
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
    },
  }
  onStageFaces(layer, (next) => {
    faces = next
    pictures.clear()
    paint()
  })
  return layer
}

/** a PNG of the space's light field at t (transparent without one) */
async function still(
  stage: Stage,
  track: Track,
  t: number,
  size: { width: number; height: number },
): Promise<string> {
  const space = asSpace(stage)
  rememberSpace(track, space)
  const draw = await loadDraw()
  const px = pictureSize(size)
  const light = Math.max(size.width, size.height) <= LIGHT_STILL
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(px.width, px.height)
      : Object.assign(document.createElement('canvas'), px)
  const ctx = canvas.getContext('2d') as Ctx2D
  paintSpace(draw, ctx, space, track, t, px.width, px.height, { light })
  if (spaceNeedsGl(space) && loadGl && typeof document !== 'undefined') {
    // the 3D scene drawn once off the page, over the field
    const box = document.createElement('div')
    try {
      const [m, maps] = await Promise.all([loadGl(), loadMaps()])
      const gl = await m.spaceGl(box, space, track, px, { pixelRatio: 1, light, maps })
      gl.draw(t)
      ctx.drawImage(gl.canvas, 0, 0, px.width, px.height)
      gl.dispose()
    } catch {
      // no WebGL here: the field alone
    }
  }
  return 'toDataURL' in canvas
    ? canvas.toDataURL('image/png')
    : blobToDataUrl(await canvas.convertToBlob({ type: 'image/png' }))
}

export const kind: StageKindModule = {
  mount,
  still,
  planes: (track, t) => spacePlanes(track, t),
}
