// SPDX-License-Identifier: Apache-2.0
// A strip's parallax layers and ground on an exported website's scroll timeline
// (docs/spec/slides-stage.md, 2.5): where the browser has CSS scroll-driven animations, each
// layer moves by a CSS animation on the page's `scroll()` timeline, a keyframe at each
// section's offset, so it moves on the compositor; the runtime draws the rest (the hero,
// the coins). The CSS animation wins over the transform the layer's own draw writes.
import { easing, runtimeEasing } from '../../animation/easing'
import { layerFollower } from '../layers/dom'
import type { Mat } from '../layers/place'
import { layerShift, type StripLayerName } from '../strip/world'
import type { Track } from '../track'

const LAYERS: StripLayerName[] = ['far', 'mid', 'near', 'front']
const sheets = new WeakMap<HTMLElement, { scope: string; style: HTMLStyleElement }>()
let scopes = 0

const r = (n: number) => Math.round(n * 1000) / 1000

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

/** the host's style sheet for its scroll animations, or null without scroll timelines */
function sheetFor(host: HTMLElement, track: Track, tops: readonly number[], max: number) {
  if (typeof CSS === 'undefined' || !CSS.supports('animation-timeline: scroll()')) return null
  if (Math.min(tops.length, track.stops.length) === 0 || max <= 0) return null
  let sheet = sheets.get(host)
  if (!sheet) {
    const style = host.ownerDocument.createElement('style')
    style.dataset.stageScroll = ''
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
 * The background layers' rules (11.6): each layer group under `host` animates on the scroll
 * timeline, a keyframe at each section's offset and seven between it and the next, its matrix
 * at the driver value the scroll gives there (`scrollT`'s eased progress)
 */
function layersCss(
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
 * A kind's background layers on the scroll timeline (canvas, space): false (nothing written)
 * without scroll timelines or without layers, so the runtime draws them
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
