// SPDX-License-Identifier: Apache-2.0
// The 3D object's layer (docs/spec/fly-through.md, 2.2 and 3.2): in `edit` and `still` the
// stop's poster as an <img> (stale posters are drawn again in `edit`); in `show` one live
// WebGL canvas drawing poseAt(t) on each draw call, over the poster until it is ready.
import type { ModelFlyThrough, FlyThrough } from '../../types-fly-through'
import type { FlyThroughFrame, FlyThroughLayer } from '../kind'
import type { Track } from '../track'
import { poseAt } from './motion'
import { designPlace } from './pose'
import type { FlyThroughLive } from './live'
import { layersPart } from '../layers/hook'
import { drawnLayers } from '../layers/fit'

/**
 * The editor's redrawing of stale stop posters (`./refresh`), given by `loadFlyThroughKind`: an
 * exported page's runtime never draws posters, so it carries none of the editor's code.
 */
let staleRefresh: ((flyThrough: ModelFlyThrough, track: Track) => void) | null = null
export function setStaleRefresh(
  refresh: (flyThrough: ModelFlyThrough, track: Track) => void,
): void {
  staleRefresh = refresh
}

const nearest = (track: Track, t: number) =>
  Math.min(Math.max(0, track.stops.length - 1), Math.max(0, Math.round(t)))

export function mountModelLayer(
  host: HTMLElement,
  first: FlyThrough,
  firstTrack: Track,
  frame: FlyThroughFrame,
): FlyThroughLayer {
  let flyThrough = first as ModelFlyThrough
  let track = firstTrack
  let t = 0
  const doc = host.ownerDocument
  const box = doc.createElement('div')
  box.style.cssText = 'position:absolute;inset:0;pointer-events:none'
  /**
   * a website's design frame on its viewport, where its page puts its content (`designPlace`,
   * 2.5): the object is drawn in it as the editor draws it in the design frame, scaled
   */
  const fit = () => {
    if (!frame.design) return
    const { x, y, scale } = designPlace(track, frame.design)
    Object.assign(box.style, {
      inset: 'auto',
      left: `${x}px`,
      top: `${y}px`,
      width: `${frame.design.width * scale}px`,
      height: `${frame.design.height * scale}px`,
    })
  }
  fit()
  const img = doc.createElement('img')
  img.alt = ''
  img.dataset.flyThroughModelPoster = ''
  img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
  box.append(img)
  // the background layers stand: the 3D object's camera is fixed (12.2)
  // (only where the layers' code is: the hook)
  const part = layersPart()
  const backs = part ? [part.layerBox(doc), part.layerBox(doc)] : []
  const fillLayers = () => {
    if (!part) return
    // standing layers only (12.1)
    const placed = part.standingLayers({ ...flyThrough, layers: drawnLayers(flyThrough) }, track)
    part.fillLayerBoxes(
      backs,
      [placed.filter((p) => !p.front), placed.filter((p) => p.front)],
      track,
    )
  }
  fillLayers()
  if (part) host.append(backs[0]!, box, backs[1]!)
  else host.append(box)

  const showPoster = () => {
    const poster = track.stops[nearest(track, t)]?.stop.poster
    if (poster) img.src = poster
    else img.removeAttribute('src')
    // inline: an exported page's img{display:block} beats the hidden attribute
    img.style.display = !poster || live !== null ? 'none' : ''
  }

  const refresh = () => {
    if (frame.mode === 'edit') staleRefresh?.(flyThrough, track)
  }

  /** the poses' own space: a website's design frame (the editor's) */
  const space = (of: Track): Track => (frame.design ? { ...of, ...frame.design } : of)
  let live: FlyThroughLive | null = null
  let destroyed = false
  const startLive = async () => {
    try {
      const { flyThroughLive } = await import('./live')
      const made = await flyThroughLive(box, flyThrough, space(track), {
        pixelRatio: frame.light ? 1 : Math.min(2, globalThis.devicePixelRatio || 1),
        seed: flyThrough.seed ?? 1,
      })
      if (destroyed) return made.dispose()
      live = made
      layer.draw(t)
    } catch {
      // no WebGL, or a model core cannot read: the posters stand in, a cut at each stop
    }
  }

  const layer: FlyThroughLayer = {
    ready: frame.mode === 'show' ? startLive() : Promise.resolve(),
    draw(next, _moving, jump) {
      t = next
      showPoster()
      // a jump goes straight from the leaving pose to the arriving one (11.1)
      live?.draw(
        poseAt(space(jump ?? track), frame.reduced ? nearest(track, t) : t, {
          light: frame.light,
        }),
      )
    },
    resize() {
      if (live) layer.draw(t)
    },
    update(nextFlyThrough, nextTrack) {
      const model = nextFlyThrough as ModelFlyThrough
      const replaced = model.src !== flyThrough.src
      flyThrough = model
      track = nextTrack
      fit()
      fillLayers()
      if (replaced && live) {
        live.dispose()
        live = null
        void startLive()
      }
      layer.draw(t)
      refresh()
    },
    destroy() {
      destroyed = true
      live?.dispose()
      live = null
      box.remove()
      for (const b of backs) b.remove()
    },
  }
  showPoster()
  refresh()
  return layer
}
