// SPDX-License-Identifier: Apache-2.0
// The background layers on an exported website's scroll timeline (docs/spec/fly-through.md,
// 12.6): where the browser has CSS scroll-driven animations, each layer group animates on the
// page's `scroll()` timeline, so it moves on the compositor; the CSS animation wins over the
// transform the layer's own draw writes. Shared by every kind's runtime (the strip's lane
// adds its own rules in ./scroll-css.ts).
import { easing } from '../../animation/easing'
import { layerFollower } from '../layers/dom'
import type { Mat } from '../layers/place'
import type { Track } from '../track'

const sheets = new WeakMap<HTMLElement, { scope: string; style: HTMLStyleElement }>()
let scopes = 0

export const r = (n: number) => Math.round(n * 1000) / 1000

/** the host's style sheet for its scroll animations, or null without scroll timelines */
export function sheetFor(host: HTMLElement, track: Track, tops: readonly number[], max: number) {
  if (typeof CSS === 'undefined' || !CSS.supports('animation-timeline: scroll()')) return null
  if (Math.min(tops.length, track.stops.length) === 0 || max <= 0) return null
  let sheet = sheets.get(host)
  if (!sheet) {
    const style = host.ownerDocument.createElement('style')
    style.dataset.flyThroughScroll = ''
    host.ownerDocument.head.append(style)
    sheet = { scope: `gs-scroll-${++scopes}`, style }
    host.classList.add(sheet.scope)
    sheets.set(host, sheet)
  }
  return sheet
}

/** keyframes a layer gets between two sections' offsets (besides the sections' own) */
const BETWEEN = 7

/**
 * The background layers' rules: each layer group under `host` animates on the scroll
 * timeline, a keyframe at each section's offset and seven between it and the next, its matrix
 * at the driver value the scroll gives there (`scrollT`'s eased progress)
 */
export function layersCss(
  host: HTMLElement,
  scope: string,
  track: Track,
  tops: readonly number[],
  max: number,
): string {
  const n = Math.min(tops.length, track.stops.length)
  let css = ''
  for (const el of host.querySelectorAll('[data-back-layer]')) {
    const at = layerFollower(el)
    if (!at) continue
    const name = `${scope}-l${(el as HTMLElement).dataset.backLayer}`
    const frame = (offset: number, t: number) => `${r(offset)}%{transform:${matrixCss(at(t))}}`
    const offset = (i: number) => (Math.min(max, Math.max(0, tops[i]!)) / max) * 100
    const frames: string[] = []
    if (tops[0]! > 0) frames.push(frame(0, 0))
    for (let i = 0; i < n; i++) {
      frames.push(frame(offset(i), i))
      if (i + 1 >= n) continue
      const ease = easing(track.stops[i + 1]!.ease)
      const a = offset(i)
      const b = offset(i + 1)
      for (let k = 1; k <= BETWEEN; k++) {
        const p = k / (BETWEEN + 1)
        if (b > a) frames.push(frame(a + (b - a) * p, i + ease(p)))
      }
    }
    frames.push(frame(100, n - 1))
    css += `@keyframes ${name}{${frames.join('')}}`
    css += `.${scope} [data-back-layer="${(el as HTMLElement).dataset.backLayer}"]{animation:${name} auto linear both;animation-timeline:scroll(root block)}`
  }
  return css
}

const matrixCss = (m: Mat) => `matrix(${m.map(r).join(',')})`

/**
 * A kind's background layers on the scroll timeline (canvas, space, road): false (nothing
 * written) without scroll timelines or without layers, so the runtime draws them
 */
export function layersScrollCss(
  host: HTMLElement,
  track: Track,
  tops: readonly number[],
  max: number,
): boolean {
  if (!host.querySelector('[data-back-layer]')) return false
  const sheet = sheetFor(host, track, tops, max)
  if (!sheet) return false
  sheet.style.textContent = layersCss(host, sheet.scope, track, tops, max)
  return true
}
