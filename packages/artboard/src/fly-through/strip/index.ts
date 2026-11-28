// SPDX-License-Identifier: Apache-2.0
// The platformer strip fly-through kind (docs/spec/fly-through.md, 3.1): a side-scrolling world
// with parallax layers; each slide's content is fixed to its stop in the world.
import { fnv1a } from '../../animation/random'
import { svgDataUrl } from '../../utils/generated-icon'
import { worldAt } from '../driver'
import { between, type PlaneShot, type FlyThroughKindModule } from '../kind'
import type { StripFlyThrough } from '../../types-fly-through'
import type { Track } from '../track'
import { mountStrip } from './layer'
import { stillSvg } from './render'
import { stripScene, stripShot } from './world'

const stills = new Map<string, string>()

/** the fly-through at t as SVG markup (Node-safe): the hero standing, every layer in place */
export function stripStill(
  flyThrough: StripFlyThrough,
  track: Track,
  t: number,
  size: { width: number; height: number },
  light = false,
): string {
  const scene = stripScene(flyThrough, track)
  return stillSvg(scene, stripShot(scene, t, 0), size, light)
}

/** each slide's content fixed to its stop in the world: the slides in view, a and b */
export function stripPlanes(track: Track, t: number): PlaneShot[] {
  const camX = worldAt(track, t)
  const [a, b] = between(track, t)
  return [...new Set(t > a ? [a, b] : [a])]
    .filter((i) => track.stops[i])
    .map((index) => ({
      index,
      transform: `translateX(${Math.round((track.stops[index]!.at - camX) * 100) / 100}px)`,
      opacity: 1,
      z: index + 1,
    }))
}

export const kind: FlyThroughKindModule = {
  mount: (host, flyThrough, track, frame) =>
    mountStrip(host, flyThrough as StripFlyThrough, track, frame),
  async still(flyThrough, track, t, size) {
    const key = `${fnv1a(JSON.stringify(flyThrough))}:${fnv1a(JSON.stringify(track))}:${t}:${size.width}x${size.height}`
    let url = stills.get(key)
    if (!url) {
      url = svgDataUrl(stripStill(flyThrough as StripFlyThrough, track, t, size))
      stills.set(key, url)
    }
    return url
  },
  planes: stripPlanes,
}
