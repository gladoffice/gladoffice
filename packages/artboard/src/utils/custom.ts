// SPDX-License-Identifier: Apache-2.0
// The properties a user set by hand (docs/spec/template-semantics.md, Visual styles): an
// edit that changes an element's look adds the changed properties to its `custom` list,
// which a visual style then leaves as they are. Only user edits (the editor's element
// updates and the AI's design ops) record them; templates, keeping content, themes and
// Recolor do not. A page records its transition the same way (animation/effects.ts).
import { NEUTRAL_FILTERS, type CanvasElement, type ImageFilters, type Page } from '../types'

/** the look of an element: what a style writes and a user edit marks as the user's own */
export const LOOK_KEYS = [
  // colours, fills and outlines
  'fill',
  'fillImage',
  'fillPattern',
  'stroke',
  'strokeWidth',
  'strokeStyle',
  'strokeGradient',
  'strokeCap',
  'strokeJoin',
  'strokeCompound',
  'strokeKind',
  'strokeParams',
  'startCap',
  'endCap',
  'color',
  'backgroundColor',
  'strokeColor',
  'bulletColor',
  'borderColor',
  'borderWidth',
  'opacity',
  // fonts
  'fontFamily',
  'fontSize',
  'fontWeight',
  'italic',
  'underline',
  'strike',
  'letterSpacing',
  'lineHeight',
  'textTransform',
  // shapes and frames
  'radius',
  'mask',
  'shadow',
  'glow',
  'softEdge',
  'reflection',
  'bevel',
  // motion
  'animation',
  'animations',
  // photos
  'filters',
  'recolor',
] as const

/** a text's runs' own formatting, as the custom name */
const RUNS = 'runs'

interface Look {
  values: Map<string, string>
  runs: Set<string>
}

/** the distinct formatting a text's runs carry over the box's (links aside) */
function runStyles(el: CanvasElement): Set<string> {
  const out = new Set<string>()
  if (el.type !== 'text' || !el.paragraphs) return out
  for (const p of el.paragraphs)
    for (const { text: _text, href: _href, ...style } of p.runs) {
      const keys = Object.keys(style).sort()
      if (keys.length)
        out.add(JSON.stringify(keys.map((k) => [k, (style as Record<string, unknown>)[k]])))
    }
  return out
}

function lookOf(el: CanvasElement): Look {
  const values = new Map<string, string>()
  const own = el as unknown as Record<string, unknown>
  for (const k of LOOK_KEYS) if (own[k] !== undefined) values.set(k, JSON.stringify(own[k]))
  return { values, runs: runStyles(el) }
}

/** each element of a subtree by id, with its look */
function looks(el: CanvasElement, out = new Map<string, Look>()): Map<string, Look> {
  out.set(el.id, lookOf(el))
  if (el.type === 'group') for (const c of el.children) looks(c, out)
  return out
}

/** add the properties whose value differs from `before` to the element's custom list */
function mark(el: CanvasElement, before: Look) {
  const after = lookOf(el)
  const changed = LOOK_KEYS.filter((k) => before.values.get(k) !== after.values.get(k))
  if ([...after.runs].some((s) => !before.runs.has(s))) changed.push(RUNS as never)
  markCustom(el, ...changed)
}

/** add property names to an element's or a page's custom list, once each */
export function markCustom(target: { custom?: string[] }, ...keys: string[]): void {
  const custom = new Set(target.custom ?? [])
  const size = custom.size
  for (const k of keys) custom.add(k)
  if (custom.size !== size) target.custom = [...custom]
}

/**
 * Record what an edit by hand changed: the look properties it changed on the element and
 * on the elements inside it (a group) join their `custom` lists. Works on immer drafts.
 */
export function recordHandEdit(el: CanvasElement, edit: (el: CanvasElement) => void): void {
  const before = looks(el)
  edit(el)
  markChanges(el, before)
}

/** a snapshot of an element's (and its children's) look, for `markChanges` */
export const lookSnapshot = (el: CanvasElement): Map<string, Look> => looks(el)

/** mark the look properties changed since `before` (`lookSnapshot`) as the user's own */
export function markChanges(el: CanvasElement, before: Map<string, Look>): void {
  const visit = (e: CanvasElement) => {
    const was = before.get(e.id)
    if (was) mark(e, was)
    if (e.type === 'group') e.children.forEach(visit)
  }
  visit(el)
}

const neutral = (f: ImageFilters) =>
  (Object.keys(NEUTRAL_FILTERS) as (keyof ImageFilters)[]).every((k) => f[k] === NEUTRAL_FILTERS[k])

/**
 * An imported page (PowerPoint): its animations, picture filters and recolour and its
 * transition were set by hand in the other app, so they are marked as the user's own.
 */
export function markImported(page: Page): void {
  if (page.transition) markCustom(page, 'transition')
  const visit = (el: CanvasElement) => {
    const keys: string[] = []
    if (el.animation) keys.push('animation')
    if (el.animations?.length) keys.push('animations')
    if (el.type === 'image') {
      if (el.filters && !neutral(el.filters)) keys.push('filters')
      if (el.recolor) keys.push('recolor')
    }
    if (keys.length) markCustom(el, ...keys)
    if (el.type === 'group') el.children.forEach(visit)
  }
  page.elements.forEach(visit)
}
