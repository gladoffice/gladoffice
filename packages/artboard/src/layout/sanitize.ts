// SPDX-License-Identifier: Apache-2.0
// Auto layout fields read from a .glad file (docs/spec/auto-layout.md, .glad parser): what
// is invalid is dropped, never the element; a group whose auto layout is invalid stays
// absolute with its stored geometry.
import { normalizeDiagram } from '@gladoffice/diagram-core'
import { safeImageSrc } from '../export/safe-image-src'

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const nonNeg = (v: unknown) => num(v) && v >= 0
const insets = (v: unknown) =>
  typeof v === 'object' &&
  v !== null &&
  ['t', 'r', 'b', 'l'].every((k) => num((v as Record<string, unknown>)[k]))
const obj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** a hive's `{columns, gap}`: columns an integer 1–24, gap ≥ 0, nothing else */
const hive = (v: unknown) =>
  obj(v) &&
  Object.keys(v).length === 2 &&
  Number.isInteger(v.columns) &&
  (v.columns as number) >= 1 &&
  (v.columns as number) <= 24 &&
  nonNeg(v.gap)

const DIRECTIONS = new Set(['row', 'column'])
const ALIGN = new Set(['start', 'center', 'end', 'stretch'])
const JUSTIFY = new Set(['start', 'center', 'end', 'space-between'])
const SIZING = new Set(['fixed', 'fill', 'hug'])
const H = new Set(['left', 'right', 'left-right', 'center', 'scale'])
const V = new Set(['top', 'bottom', 'top-bottom', 'center', 'scale'])
const TEXT_ALIGN = new Set(['left', 'center', 'right', 'justify'])

/** the checks of each auto layout field */
const AUTO: Record<string, (v: unknown) => boolean> = {
  direction: (v) => DIRECTIONS.has(v as string),
  gap: nonNeg,
  lineGap: nonNeg,
  padding: (v) => insets(v) && Object.values(v as object).every(nonNeg),
  wrap: (v) => typeof v === 'boolean',
  align: (v) => ALIGN.has(v as string),
  justify: (v) => JUSTIFY.has(v as string),
  swipe: (v) => typeof v === 'boolean',
}

const CHILD: Record<string, (v: unknown) => boolean> = {
  width: (v) => SIZING.has(v as string),
  height: (v) => SIZING.has(v as string) || v === 'ratio',
  grow: (v) => num(v) && v > 0,
  minWidth: nonNeg,
  maxWidth: nonNeg,
  minHeight: nonNeg,
  ratio: (v) => num(v) && v > 0,
  margin: insets,
  absolute: (v) => typeof v === 'boolean',
  pin: (v) => v === 'top' || v === 'bottom' || v === 'stay',
  constraints: (v) => obj(v) && H.has(v.h as string) && V.has(v.v as string),
}

/** only the known fields that pass their check */
function clean(
  v: unknown,
  checks: Record<string, (v: unknown) => boolean>,
): Record<string, unknown> | null {
  if (!obj(v)) return null
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v)) if (checks[k]?.(x)) out[k] = x
  return out
}

/** a whole auto layout, or null: every required field valid */
function validAutoLayout(v: unknown): boolean {
  if (!obj(v)) return false
  for (const k of ['direction', 'gap', 'padding', 'align', 'justify'])
    if (!AUTO[k]!(v[k])) return false
  return Object.entries(v).every(([k, x]) => AUTO[k]?.(x) ?? false)
}

const OVERRIDE: Record<string, (v: unknown) => boolean> = {
  hidden: (v) => typeof v === 'boolean',
  order: num,
  x: num,
  y: num,
  width: nonNeg,
  height: nonNeg,
  fontSize: (v) => num(v) && v > 0,
  align: (v) => TEXT_ALIGN.has(v as string),
  collapse: (v) => typeof v === 'boolean',
  lineHeight: (v) => num(v) && v > 0,
  accordion: (v) => typeof v === 'boolean',
  ctaBar: (v) => typeof v === 'string' && v.length > 0,
}

function cleanOverride(v: unknown, group: boolean): Record<string, unknown> | null {
  if (!obj(v)) return null
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v)) {
    if (k === 'layout') {
      const l = clean(x, CHILD)
      if (l && Object.keys(l).length) out.layout = l
    } else if (k === 'autoLayout' && group) {
      const a = clean(x, AUTO)
      if (a && Object.keys(a).length) out.autoLayout = a
    } else if (OVERRIDE[k]?.(x) && ((k !== 'collapse' && k !== 'accordion') || group)) out[k] = x
  }
  return Object.keys(out).length ? out : null
}

/**
 * Sanitizes an element's or a page's auto layout fields in place. `kind` says what carries
 * them: a group, another element, or a page.
 */
export function sanitizeLayout(
  target: Record<string, unknown>,
  kind: 'group' | 'element' | 'page',
): void {
  const container = kind !== 'element'
  // drawn only, never stored
  delete target.drawScale
  if (target.chrome !== undefined && target.chrome !== 'status-bar') delete target.chrome
  if (target.autoLayout !== undefined && !(container && validAutoLayout(target.autoLayout)))
    delete target.autoLayout
  if (
    target.scaleContent !== undefined &&
    !(kind === 'group' && target.scaleContent === true && !target.autoLayout)
  )
    delete target.scaleContent
  if (
    target.honeycomb !== undefined &&
    !(kind === 'group' && !target.autoLayout && hive(target.honeycomb))
  )
    delete target.honeycomb
  if (target.diagram !== undefined) {
    if (kind === 'group' && !target.autoLayout && obj(target.diagram)) {
      const diagram = normalizeDiagram(target.diagram)
      // a node picture is drawn later as an image: never a remote one
      for (const n of diagram.nodes) if (!safeImageSrc(n.picture)) delete n.picture
      target.diagram = diagram
    } else delete target.diagram
  }
  const parts = target.diagramParts
  if (
    parts !== undefined &&
    !(target.diagram && obj(parts) && Object.values(parts).every((v) => typeof v === 'string'))
  )
    delete target.diagramParts
  // a page's `layout` is its slide layout's name: not ours
  if (target.layout !== undefined && kind !== 'page') {
    const l = clean(target.layout, CHILD)
    if (l && Object.keys(l).length) target.layout = l
    else delete target.layout
  }
  if (target.responsive !== undefined) {
    const out: Record<string, unknown> = {}
    if (obj(target.responsive))
      for (const bp of ['tablet', 'phone']) {
        const o = cleanOverride(target.responsive[bp], container && !!target.autoLayout)
        if (o) out[bp] = o
      }
    if (Object.keys(out).length) target.responsive = out
    else delete target.responsive
  }
}
