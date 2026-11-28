// SPDX-License-Identifier: Apache-2.0
// The Morph transition (docs/spec/editors.md, Morph): elements the two slides share move,
// resize, turn and change colour and opacity from where they were to where they are.
import type { CanvasElement, Page } from '../types'

interface MorphPair {
  from: CanvasElement
  to: CanvasElement
}

/** what makes two elements the same object when their names do not say */
function contentKey(el: CanvasElement): string | null {
  if (el.type === 'text') return el.text.trim() ? `text:${el.text}` : null
  if (el.type === 'image') return el.src ? `image:${el.src}` : null
  if (el.type === 'shape') return `shape:${el.path ?? el.shapeId}`
  if (el.type === 'media') return `media:${el.src}`
  return null
}

/**
 * The elements of `from` and `to` that Morph moves between, as PowerPoint matches them:
 * the same name first (PowerPoint's "!!" names included), then the same content (text,
 * picture, shape); each element at most once, in layer order.
 */
export function morphPairs(from: Page, to: Page): MorphPair[] {
  const pairs: MorphPair[] = []
  const used = new Set<string>()
  const shown = (p: Page) => p.elements.filter((e) => !e.hidden)
  for (const key of [(e: CanvasElement) => e.name ?? null, contentKey])
    for (const el of shown(to)) {
      if (pairs.some((p) => p.to === el)) continue
      const k = key(el)
      if (!k) continue
      const match = shown(from).find((o) => !used.has(o.id) && o.type === el.type && key(o) === k)
      if (!match) continue
      used.add(match.id)
      pairs.push({ from: match, to: el })
    }
  return pairs
}

/** the numbers Morph moves: the box, the turn and the opacity (as `box` writes them) */
const TWEENED = ['x', 'y', 'width', 'height', 'rotation', 'opacity'] as const

/**
 * `from` moved towards `to` by `p` (0–1), as Morph moves a shared element: its box, turn and
 * opacity interpolated linearly; everything else is `from`'s (the fixed camera's tween,
 * docs/spec/slides-stage.md, 12.3)
 */
export function morphTween<T extends CanvasElement>(
  from: T,
  to: Pick<CanvasElement, (typeof TWEENED)[number]>,
  p: number,
): T {
  if (p <= 0) return from
  const out = { ...from }
  for (const key of TWEENED) out[key] = from[key] + (to[key] - from[key]) * Math.min(1, p)
  return out
}

const box = (el: CanvasElement) => ({
  left: `${el.x}px`,
  top: `${el.y}px`,
  width: `${el.width}px`,
  height: `${el.height}px`,
  transform: `rotate(${el.rotation}deg)`,
  opacity: String(el.opacity),
})

/**
 * Play Morph on the new slide's rendering in `root`: matched elements tween from their
 * old place and look, the rest fade in. (The old slide's other elements fade out in a
 * layer of the caller's.)
 */
export function playMorph(root: HTMLElement, pairs: MorphPair[], to: Page, duration: number) {
  const options: KeyframeAnimationOptions = { duration, easing: 'ease-in-out' }
  // compared, not put in a selector: an id from a file may hold any character
  const node = (id: string) =>
    Array.prototype.find.call(
      root.querySelectorAll('[data-el-id]'),
      (n: HTMLElement) => n.getAttribute('data-el-id') === id,
    ) as HTMLElement | undefined
  const matched = new Set(pairs.map((p) => p.to.id))
  for (const { from, to: el } of pairs) {
    const n = node(el.id)
    if (!n || typeof n.animate !== 'function') continue
    n.animate([box(from), box(el)], options)
    // colour: a shape's fill, a text's colour
    if (from.type === 'shape' && el.type === 'shape') {
      const path = n.querySelector('path')
      if (
        path &&
        typeof from.fill === 'string' &&
        typeof el.fill === 'string' &&
        from.fill !== el.fill
      )
        path.animate([{ fill: from.fill }, { fill: el.fill }], options)
    }
    if (from.type === 'text' && el.type === 'text' && from.color !== el.color) {
      const text = n.firstElementChild as HTMLElement | null
      text?.animate([{ color: from.color }, { color: el.color }], options)
    }
  }
  for (const el of to.elements) {
    if (matched.has(el.id) || el.hidden) continue
    const n = node(el.id)
    if (n && typeof n.animate === 'function')
      n.animate([{ opacity: '0' }, { opacity: String(el.opacity) }], options)
  }
}
