// SPDX-License-Identifier: Apache-2.0
// A strip's parallax layers and ground on an exported website's scroll timeline
// (docs/spec/slides-stage.md, 2.5): where the browser has CSS scroll-driven animations, each
// layer moves by a CSS animation on the page's `scroll()` timeline, a keyframe at each
// section's offset, so it moves on the compositor; the runtime draws the rest (the hero,
// the coins). The CSS animation wins over the transform the layer's own draw writes. The
// background layers' rules are ./layers-scroll.ts's.
import { runtimeEasing } from '../../animation/easing'
import { layerShift, type StripLayerName } from '../strip/world'
import type { Track } from '../track'
import { layersCss, layersScrollCss, r, sheetFor } from './layers-scroll'

export { layersScrollCss }

const LAYERS: StripLayerName[] = ['far', 'mid', 'near', 'front']

/**
 * Animate the strip layer in `host` on the root's scroll: `tops` the sections' scroll
 * offsets, `max` the page's scroll range. Called again on a resize, it rewrites its rules.
 * False (nothing written) where the browser has no scroll timelines.
 */
export function stripScrollCss(
  host: HTMLElement,
  track: Track,
  tops: readonly number[],
  max: number,
  light: boolean,
): boolean {
  const sheet = sheetFor(host, track, tops, max)
  if (!sheet) return false
  const n = Math.min(tops.length, track.stops.length)
  const { scope } = sheet
  let css = layersCss(host, scope, track, tops, max)
  // the light mode's far layer stands (2.6)
  for (const name of LAYERS.filter((l) => !(light && l === 'far'))) {
    const frames: string[] = []
    const at = (i: number) =>
      `transform:translateX(${r(layerShift(name, track.stops[i]!.at, light))}px)`
    // before the first section the camera rests on its stop
    if (tops[0]! > 0) frames.push(`0%{${at(0)}}`)
    for (let i = 0; i < n; i++) {
      const offset = r((Math.min(max, Math.max(0, tops[i]!)) / max) * 100)
      const ease =
        i + 1 < n
          ? `;animation-timing-function:${runtimeEasing(track.stops[i + 1]!.ease, 1000)}`
          : ''
      frames.push(`${offset}%{${at(i)}${ease}}`)
    }
    // past the last section's top it stays there
    frames.push(`100%{${at(n - 1)}}`)
    css += `@keyframes ${scope}-${name}{${frames.join('')}}`
    css += `.${scope} [data-layer="${name}"]{animation:${scope}-${name} auto linear both;animation-timeline:scroll(root block)}`
  }
  sheet.style.textContent = css
  return true
}
