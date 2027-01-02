// SPDX-License-Identifier: Apache-2.0
// What is still a template's sample (docs/spec/template-semantics.md, Samples): an element that
// comes in with a template gets an id ending in a print of what it holds, and is a sample while
// the print fits. Whatever else a document holds is the person's.
import { fnv1a } from '../animation/random'
import type { CanvasElement, Page } from '../types'
import { uid } from './id'
import { placedElements } from './placed'

/** the id has a print: of a sample, or of the page after a page */
export const hasPrint = (of: { id: string }) => /^([^_]{10}|.+_rest)_[0-9a-z]{7}$/.test(of.id)

/**
 * The look and place, at any depth, that a template, another page size, a style or the
 * editor's drawing writes itself; a print covers every other field (samples.test.ts)
 */
export const LOOK: ReadonlySet<string> = new Set(
  `id custom children connector x y width height rotation layout responsive columns padding insets
  align autoHeight fontScale lnSpcReduction poster posterOf fontFamily fontSize fontWeight color
  colors bulletColor borderColor borderWidth background fill fillPattern fillSketch stroke strokeCap
  strokeCompound strokeGradient strokeKind strokeParams strokeStyle strokeWidth shapeId adjust
  plateCorners mask radius shadow glow filters recolor animation animations pointColors gridlines
  gridColor lineWidth barRadius gapWidthPct dataLabels marker texture naturalAspect`.split(/\s+/),
)

/** the hash of an object's long text (a picture), kept beside it */
const hashes = new WeakMap<object, { text: string; hash: number }>()
function hashOf(of: object, text: string): number {
  let kept = hashes.get(of)
  if (kept?.text !== text) hashes.set(of, (kept = { text, hash: fnv1a(text) }))
  return kept.hash
}

/** `v` without its look, its fields in one order, and an empty or false one like none */
function held(v: unknown, look = LOOK): unknown {
  if (!v || typeof v !== 'object') return v
  if (Array.isArray(v)) return v.map((x) => held(x, look))
  const of = v as Record<string, unknown>
  // not a link to a page: that goes with its page, whoever's the element is
  if ('page' in of && look === LOOK) return []
  const keys = Object.keys(of).filter((key) => !look.has(key))
  return keys.sort().flatMap((key) => {
    const x = of[key]
    if (key === 'href' && String(x).startsWith('page:')) return []
    if (typeof x === 'string' && x.length > 999) return [key, hashOf(of, x)]
    // a code's parameters have names of their own
    let h = held(x, key === 'params' ? new Set() : look)
    // a run of words and nothing else says what the text already says: saving drops it
    if (key === 'runs' && Array.isArray(h)) h = h.filter((run) => run[2] || run[0] !== 'text')
    return isEmpty(h) ? [] : [key, h]
  })
}
const isEmpty = (h: unknown): boolean =>
  Array.isArray(h) ? h.every(isEmpty) : h === undefined || h === null || h === false || h === ''

/** what the app keeps up itself is not what an element holds */
function content(of: CanvasElement | Page): unknown {
  if ('elements' in of) return of.notes
  // a style swaps ornaments, textures and icons for its own, unless the user chose them
  if (!of.custom?.some((k) => /^(generated|picture|fillImage)$/.test(k))) {
    const photo =
      of.type === 'image' && !of.picture && !of.src.startsWith('data:image/svg+xml;charset')
    if (/^(ornament|texture)$/.test(of.deco ?? '') && of.type !== 'text' && !photo)
      return { link: of.link }
    if (of.type === 'image' && of.generated)
      return { ...of, src: '', generated: of.generated.kind === 'qr' && of.generated }
  }
  // a field or a formula counts itself
  if (of.type === 'text' && (of.field || of.calc)) return { ...of, text: '', paragraphs: [] }
  return of
}

const hash = (text = '', length = 7) => fnv1a(text).toString(36).padStart(length, '0')
const print = (of: CanvasElement | Page) => hash(JSON.stringify(held(content(of))))

/**
 * the id of what the app puts on a page, with a template or a style: every way in gives it.
 * `name`: what is made again each time, such as a page's texture, has the same id each time
 */
export const sampleId = (of: CanvasElement | Page, name?: string): string =>
  `${name ? hash(name, 10) : uid()}_${print(of)}`

/** as it came with its template; of a page, its notes. Any id not made here is the person's */
export const isSample = (of: CanvasElement | Page): boolean =>
  hasPrint(of) && of.id.endsWith(print(of))

/** a new id for a copy that is what its original is: a page's copy holds the same samples */
export const copyId = (of: { id: string }): string => uid() + (hasPrint(of) ? of.id.slice(-8) : '')

/** the id of the page after `id` for what had no room on it: a print of all the user's on it */
export function restId(id: string, { elements, name, notes, comments }: Page): string {
  const own = placedElements(elements).filter(({ el }) => !isSample(el))
  const parts = own.map(({ el }) => [el.id, held(content(el))])
  return `${id}_rest_${hash(JSON.stringify([name, notes, comments, parts]))}`
}

/** the page after `pages[at]` that a template made for it, while it is there as it was made */
export function restOf(pages: Page[], at: number): Page[] {
  const next = pages[at + 1]
  return next?.id.includes('_rest_') && next.id === restId(pages[at]!.id, next) ? [next] : []
}
