// SPDX-License-Identifier: Apache-2.0
// The world and its transparent foreground canvas (docs/spec/fly-through.md, 14.3).
import type { FlyThrough, FlyThroughKind } from '../types-fly-through'
import type { FlyThroughKindModule, FlyThroughLayer } from './kind'
import { onFlyThroughFaces, setFlyThroughFaces } from './faces'
import { loadFlyThroughKindWithArt } from './load-art'
import { canvasOf, type FlyThroughSlides } from './slides'
import { baseTrack, flyThroughTrack, trackFlyThrough, type Track } from './track'

const canvasTracks = new WeakMap<Track, Track>()

function foreground(ft: FlyThrough, track: Track) {
  const canvas = canvasOf(ft)!
  let view = canvasTracks.get(track)
  if (!view) {
    view = flyThroughTrack(canvas, track.stops, track)
    canvasTracks.set(track, view)
  }
  return { canvas, view }
}

function planeTrack(track: Track): Track {
  const base = baseTrack(track)
  return foreground(trackFlyThrough(base)!, base).view
}

export async function loadFlyThroughStack(
  kind: FlyThroughKind,
  slides: FlyThroughSlides,
): Promise<FlyThroughKindModule> {
  if (slides !== 'canvas') {
    const world = await loadFlyThroughKindWithArt(kind)
    return slides === 'flat' ? { ...world, planes: () => [] } : world
  }
  const [world, front] = await Promise.all([
    loadFlyThroughKindWithArt(kind),
    loadFlyThroughKindWithArt('canvas'),
  ])
  return {
    ...world,
    planeTrack,
    planes: (track, t) => front.planes(planeTrack(track), t),
    mount(host, flyThrough, track, frame) {
      const hosts = [0, 1].map(() => {
        const el = host.ownerDocument.createElement('div')
        el.style.cssText = 'position:absolute;inset:0;isolation:isolate;pointer-events:none'
        host.append(el)
        return el
      })
      const { canvas, view } = foreground(flyThrough, track)
      const back = world.mount(hosts[0]!, flyThrough, track, frame)
      const over = front.mount(hosts[1]!, canvas, view, frame)
      const layer: FlyThroughLayer = {
        ready: Promise.all([back.ready, over.ready]).then(() => {}),
        draw(t, moving, jump) {
          back.draw(t, moving, jump)
          over.draw(t, moving)
        },
        resize(width, height) {
          back.resize(width, height)
          over.resize(width, height)
        },
        update(next, nextTrack) {
          const { canvas, view } = foreground(next, nextTrack)
          back.update(next, nextTrack)
          over.update(canvas, view)
        },
        destroy() {
          back.destroy()
          over.destroy()
          for (const el of hosts) el.remove()
        },
      }
      onFlyThroughFaces(layer, (faces) => setFlyThroughFaces(over, faces))
      return layer
    },
  }
}
