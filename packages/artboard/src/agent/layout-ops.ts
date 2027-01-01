// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { current, isDraft } from 'immer'
import { OpError } from '@gladoffice/platform/op-catalog'
import { resolveKind } from '../export/html/kind'
import type {
  ArtboardDocument,
  AutoLayout,
  Breakpoint,
  CanvasElement,
  GroupElement,
  LayoutChild,
  LayoutOverride,
  Page,
} from '../types'
import { effectiveElement, type Width } from '../layout/breakpoints'
import { convertPage } from '../layout/convert'
import { isRtlDocument } from '../layout/direction'
import { storedMeasure } from '../components/responsive/measure'
import {
  autoLayoutOf,
  ctaBarOf,
  flowChildren,
  moveInFlowTo,
  parentOf,
  pinPatch,
  resetElement,
  resetField,
  setAutoLayout,
  setCtaBar,
  setHiddenAt,
  switchValue,
  writeAt,
} from '../components/responsive/ops'
import { fixPositions } from '../utils/ungroup'
import { element, elementId, pageIndex, pageRef, relayIn, type OpRecord } from './op-common'
import { PAGE_STRUCTURES } from './page-structures'

/**
 * The auto layout ops of the design catalog (docs/spec/agent-editors.md, Design and Slides ›
 * Auto layout, sizing, constraints and breakpoints): each the Layout popover's own write
 * (components/responsive/ops.ts) at a width, checked as the popover offers it.
 */

const at = z
  .enum(['desktop', 'tablet', 'phone'])
  .optional()
  .describe("desktop (default: the stored design; an app's phone screen), tablet or phone")
const px = (max: number) => z.number().min(0).max(max).describe('px')
const insets = (min: number) =>
  z
    .object({
      t: z.number().min(min).max(2000).describe('px'),
      r: z.number().min(min).max(2000).describe('px'),
      b: z.number().min(min).max(2000).describe('px'),
      l: z.number().min(min).max(2000).describe('px'),
    })
    .strict()
    .describe('px; l is the start side (the right on a right-to-left page)')
const sizing = z.enum(['fixed', 'fill', 'hug'])
const nullablePx = px(20_000).nullable().describe('px; null removes it')

/** the override fields `reset` may name (auto-layout.md, Breakpoints) */
const RESETTABLE = new Set([
  'hidden',
  'order',
  'x',
  'y',
  'width',
  'height',
  'layout',
  'autoLayout',
  'fontSize',
  'align',
  'collapse',
  'lineHeight',
  'accordion',
])

export const LAYOUT_OP_SCHEMAS = {
  setAutoLayout: z
    .object({
      op: z.literal('setAutoLayout'),
      id: elementId,
      at,
      on: z
        .boolean()
        .optional()
        .describe('true turns auto layout on (nothing moves), false removes it (desktop only)'),
      direction: z.enum(['row', 'column']).optional(),
      gap: px(2000).optional(),
      lineGap: px(2000).optional().describe('px between wrapped lines'),
      padding: z
        .union([px(2000), insets(0)])
        .optional()
        .describe('px: one number or {t, r, b, l}'),
      wrap: z.boolean().optional().describe('rows only'),
      align: z.enum(['start', 'center', 'end', 'stretch']).optional().describe('across'),
      justify: z.enum(['start', 'center', 'end', 'space-between']).optional().describe('along'),
    })
    .strict()
    .describe(
      "A group's auto layout (a website's or app's layout frame): on or off, direction, gap, padding, wrap, alignment",
    ),
  setSizing: z
    .object({
      op: z.literal('setSizing'),
      id: elementId,
      at,
      width: sizing.optional(),
      height: z.enum(['fixed', 'fill', 'hug', 'ratio']).optional(),
      grow: z
        .number()
        .positive()
        .max(10_000)
        .nullable()
        .optional()
        .describe('fill share, a ratio among the growing siblings; null removes it'),
      minWidth: nullablePx.optional(),
      maxWidth: nullablePx.optional(),
      minHeight: nullablePx.optional(),
      margin: insets(-2000).nullable().optional().describe('px outside it; null removes it'),
    })
    .strict()
    .describe(
      'How a child of an auto layout is sized: fixed, fill (grow) or hug, min and max, margin',
    ),
  setConstraints: z
    .object({
      op: z.literal('setConstraints'),
      id: elementId,
      at,
      absolute: z.boolean().optional().describe('Ignore auto layout: placed by its constraints'),
      h: z.enum(['left', 'right', 'left-right', 'center', 'scale']).optional(),
      v: z.enum(['top', 'bottom', 'top-bottom', 'center', 'scale']).optional(),
      pin: z
        .enum(['top', 'bottom', 'stay'])
        .nullable()
        .optional()
        .describe('Fixed when scrolling: top, bottom, stay (in place); null scrolls'),
    })
    .strict()
    .describe('Take an element out of the flow, set its constraints, or fix it when scrolling'),
  setBreakpoint: z
    .object({
      op: z.literal('setBreakpoint'),
      id: elementId,
      at: z.enum(['tablet', 'phone']),
      reset: z
        .union([z.literal(true), z.array(z.string()).min(1)])
        .optional()
        .describe('true: the whole override; or field paths (fontSize, layout.width, …); first'),
      hidden: z.boolean().optional(),
      index: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('0-based index: its place among the laid-out siblings'),
      x: z.number().optional().describe('px, any value, in its parent; out of the flow only'),
      y: z.number().optional().describe('px, any value, in its parent; out of the flow only'),
      width: z.number().positive().max(20_000).optional().describe('px; fixed sizing only'),
      height: z.number().positive().max(20_000).optional().describe('px; fixed sizing only'),
      fontSize: z.number().min(1).max(999).optional().describe('px; text'),
      align: z.enum(['left', 'center', 'right']).optional().describe('text'),
      lineHeight: z.number().min(0.5).max(4).optional().describe('× the font size; text'),
      collapse: z.boolean().optional().describe('a laid-out group drawn as a menu button'),
      accordion: z.boolean().optional().describe('a column of heading-and-text pairs'),
      swipe: z.boolean().optional().describe('a row that scrolls sideways'),
      ratio: z
        .number()
        .min(0.25)
        .max(4)
        .nullable()
        .optional()
        .describe("a picture's crop ratio, width / height; null: its own"),
      stickyCta: z
        .boolean()
        .optional()
        .describe("phone: this linked element is the page's sticky call to action"),
    })
    .strict()
    .describe(
      'What a tablet or phone changes: hide, order, size, text, menu, accordion, swipe row, crop ratio, sticky call to action, reset',
    ),
  makePageResponsive: z
    .object({ op: z.literal('makePageResponsive'), page: pageRef })
    .strict()
    .describe(
      'Make page responsive: a website page without auto layout converted to it (nothing moves)',
    ),
}

type Ops = { [K in keyof typeof LAYOUT_OP_SCHEMAS]: z.infer<(typeof LAYOUT_OP_SCHEMAS)[K]> }

/** the guide lines after the layout ops (`guide design layout`) */
export const LAYOUT_GUIDE = [
  'Websites and apps lay out their pages with auto layout (write_design converts them): a layout frame is a group with autoLayout; its in-flow children are placed by it, so adjust them with these ops, not move, resize or fixPositions.',
  'design read shows autoLayout, layout (a child: width/height sizing, grow, minWidth, maxWidth, minHeight, margin, absolute, constraints, pin) and responsive (tablet and phone overrides, only what changes).',
  'at: desktop writes the design itself; tablet (below 1024 px; an app from 600 px) and phone (below 640 px; websites only) write overrides that inherit the rest. Hug: texts and groups; ratio height: not texts.',
  'Typical phone fixes: setAutoLayout {id: row, at: phone, direction: column}; setBreakpoint {hidden: true} for decoration; setBreakpoint {index: 0} to put a picture first; collapse a nav at tablet; stickyCta on the main call to action.',
  ...PAGE_STRUCTURES,
]

/** refuses a document without the Layout popover */
function checkKind(doc: ArtboardDocument): 'site' | 'app' {
  const kind = resolveKind(doc)
  if (kind === 'site' || kind === 'app') return kind
  throw new OpError(
    `auto layout and breakpoints are offered on websites and apps (Layout), not in ${kind === 'deck' ? 'a presentation' : `a ${kind}`}`,
  )
}

function widthOf(kind: 'site' | 'app', at: Width | undefined): Width {
  if (at === 'phone' && kind === 'app')
    throw new OpError(
      'at: an app has no phone breakpoint: its design is the phone, and tablet applies from 600 px',
    )
  return at ?? 'desktop'
}

/** a plain copy of a draft page, for the pure writes */
const plain = (page: Page): Page => (isDraft(page) ? (current(page) as Page) : page)

/** the element, its page and its parent */
function target(doc: ArtboardDocument, id: string) {
  const { el, page } = element(doc, id)
  const hit = parentOf(page, id)!
  return { el, page, parent: hit.parent }
}

/** the page replaced by `next`, then relaid at the document's width */
function commit(doc: ArtboardDocument, page: Page, next: Page): void {
  const index = doc.pages.indexOf(page)
  doc.pages[index] = next
  relayIn(doc, doc.pages[index]!)
}

/** laid out by its parent's auto layout at a width */
function inFlow(el: CanvasElement, parent: GroupElement | Page, bp: Width): boolean {
  return !!autoLayoutOf(parent, bp) && !effectiveElement(el, bp).layout?.absolute
}

const nul = <T>(v: T | null | undefined): T | undefined => (v === null ? undefined : v)

function autoLayoutOp(doc: ArtboardDocument, kind: 'site' | 'app', op: Ops['setAutoLayout']): void {
  const bp = widthOf(kind, op.at)
  const { el, page } = target(doc, op.id)
  if (el.type !== 'group') throw new OpError(`"${op.id}" is a ${el.type}, not a group`)
  const { op: _o, id, at: _a, on, padding, ...fields } = op
  const patch: Partial<AutoLayout> = { ...fields }
  if (padding !== undefined)
    patch.padding =
      typeof padding === 'number' ? { t: padding, r: padding, b: padding, l: padding } : padding
  const changes = Object.keys(patch).length
  if (on !== undefined && bp !== 'desktop')
    throw new OpError('on: auto layout is turned on or off at the design width (at: desktop)')
  if (on === false) {
    if (!el.autoLayout) return
    if (changes) throw new OpError('on: false removes the auto layout: give no other field')
    if (!fixPositions(doc, page, id))
      throw new OpError(
        `group "${id}" is a menu or an accordion at a breakpoint: it keeps its auto layout`,
      )
    return
  }
  let next = plain(page)
  if (on && !el.autoLayout)
    next = setAutoLayout(next, id, true, storedMeasure, {
      kind,
      designWidth: doc.width,
      rtl: isRtlDocument(doc),
    })
  const group = parentOf(next, id)!.list.find((e) => e.id === id) as GroupElement
  if (!group.autoLayout && changes)
    throw new OpError(`group "${id}" has no auto layout: turn it on with on: true first`)
  const direction =
    patch.direction ?? (effectiveElement(group, bp) as GroupElement).autoLayout?.direction
  if (patch.wrap && direction !== 'row')
    throw new OpError('wrap: only a row wraps (direction: row)')
  if (changes) next = writeAt(next, id, bp, { autoLayout: patch })
  commit(doc, page, next)
}

function sizingOp(doc: ArtboardDocument, kind: 'site' | 'app', op: Ops['setSizing']): void {
  const bp = widthOf(kind, op.at)
  const { el, page, parent } = target(doc, op.id)
  if (!inFlow(el, parent, bp))
    throw new OpError(
      `"${op.id}" is not laid out by auto layout ${autoLayoutOf(parent, bp) ? '(it ignores it)' : '(its parent has none)'}${op.at ? ` at ${op.at}` : ''}: place it with setConstraints`,
    )
  const hugs = el.type === 'text' || el.type === 'group'
  if ((op.width === 'hug' || op.height === 'hug') && !hugs)
    throw new OpError(`hug: only a text or a group can hug its content, not a ${el.type}`)
  if (op.height === 'ratio' && el.type === 'text')
    throw new OpError('height: a text has no ratio height')
  const { op: _o, id, at: _a, ...fields } = op
  const patch = Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [k, nul(v)]),
  ) as Partial<LayoutChild>
  const merged = { ...effectiveElement(el, bp).layout, ...patch }
  for (const k of Object.keys(fields))
    if ((fields as Record<string, unknown>)[k] === null)
      delete (merged as Record<string, unknown>)[k]
  if (
    merged.minWidth !== undefined &&
    merged.maxWidth !== undefined &&
    merged.minWidth > merged.maxWidth
  )
    throw new OpError(`minWidth ${merged.minWidth} is above maxWidth ${merged.maxWidth}`)
  commit(doc, page, writeAt(plain(page), id, bp, { layout: patch }))
}

function constraintsOp(
  doc: ArtboardDocument,
  kind: 'site' | 'app',
  op: Ops['setConstraints'],
): void {
  const bp = widthOf(kind, op.at)
  const { el, page, parent } = target(doc, op.id)
  const flows = !!autoLayoutOf(parent, bp)
  const patch: Partial<LayoutChild> = {}
  if (op.absolute !== undefined) {
    if (!flows)
      throw new OpError(
        'absolute: only a child of an auto layout is taken out of it; this one is placed by its constraints already',
      )
    patch.absolute = switchValue(op.absolute, bp)
  }
  if (op.h !== undefined || op.v !== undefined) {
    const absolute = op.absolute ?? !!effectiveElement(el, bp).layout?.absolute
    if (flows && !absolute)
      throw new OpError(
        `h/v: "${op.id}" is laid out by its parent's auto layout: give absolute: true to place it by constraints`,
      )
    const now = effectiveElement(el, bp).layout?.constraints ?? {
      h: 'left' as const,
      v: 'top' as const,
    }
    patch.constraints = { h: op.h ?? now.h, v: op.v ?? now.v }
  }
  if (op.pin !== undefined) Object.assign(patch, pinPatch(op.pin, bp))
  if (!Object.keys(patch).length) throw new OpError('give absolute, h, v or pin')
  commit(doc, page, writeAt(plain(page), op.id, bp, { layout: patch }))
}

function breakpointOp(doc: ArtboardDocument, kind: 'site' | 'app', op: Ops['setBreakpoint']): void {
  const bp = widthOf(kind, op.at) as Breakpoint
  const { el, page } = target(doc, op.id)
  let next = plain(page)
  if (op.reset === true) next = resetElement(next, op.id, bp)
  else if (op.reset)
    for (const path of op.reset) {
      const [k, f, more] = path.split('.')
      if (
        !RESETTABLE.has(k!) ||
        more !== undefined ||
        (f !== undefined && k !== 'layout' && k !== 'autoLayout')
      )
        throw new OpError(
          `reset: "${path}" is not a breakpoint field (${[...RESETTABLE].join(', ')}, layout.<field>, autoLayout.<field>)`,
        )
      next = resetField(next, op.id, bp, path)
    }
  const now = () => parentOf(next, op.id)!.list.find((e) => e.id === op.id)!
  const parentNow = () => parentOf(next, op.id)!.parent
  const eff = () => effectiveElement(now(), bp)
  const flowing = () => inFlow(now(), parentNow(), bp)
  const group = () => (el.type === 'group' ? (eff() as GroupElement).autoLayout : undefined)
  const patch: LayoutOverride = {}
  const only = (field: string, ok: boolean, what: string) => {
    if (!ok) throw new OpError(`${field}: only ${what}`)
  }
  if (op.x !== undefined || op.y !== undefined)
    only(
      'x/y',
      !flowing(),
      'x and y place an element taken out of the flow (setConstraints absolute)',
    )
  for (const axis of ['width', 'height'] as const) {
    if (op[axis] === undefined) continue
    const sized =
      eff().layout?.[axis] ?? (axis === 'height' && el.type === 'text' ? 'hug' : 'fixed')
    if (flowing() && sized !== 'fixed')
      throw new OpError(
        `${axis}: its ${axis} ${sized}: a px ${axis} needs fixed sizing (setSizing)`,
      )
    patch[axis] = op[axis]
  }
  if (op.x !== undefined) patch.x = op.x
  if (op.y !== undefined) patch.y = op.y
  for (const k of ['fontSize', 'align', 'lineHeight'] as const)
    if (op[k] !== undefined) {
      only(k, el.type === 'text', 'a text has it')
      ;(patch as Record<string, unknown>)[k] = op[k]
    }
  if (op.collapse !== undefined) {
    only('collapse', !!group(), 'a group with auto layout becomes a menu')
    patch.collapse = op.collapse
      ? true
      : bp === 'phone' && now().responsive?.tablet?.collapse
        ? false
        : undefined
  }
  if (op.accordion !== undefined) {
    only(
      'accordion',
      group()?.direction === 'column',
      'a column (a group with auto layout) becomes an accordion',
    )
    patch.accordion = switchValue(op.accordion, bp)
  }
  if (op.swipe !== undefined) {
    only('swipe', group()?.direction === 'row', 'a row (a group with auto layout) swipes')
    patch.autoLayout = { swipe: switchValue(op.swipe, bp) ?? false }
  }
  if (op.ratio !== undefined) {
    only('ratio', el.type === 'image', 'a picture has a crop ratio')
    patch.layout = { ratio: op.ratio ?? 0 }
  }
  if (Object.keys(patch).length) next = writeAt(next, op.id, bp, patch)
  if (op.hidden !== undefined) next = setHiddenAt(next, op.id, bp, op.hidden)
  if (op.index !== undefined) {
    only('index', flowing(), 'an element laid out by auto layout has a place in it')
    const count = flowChildren(parentOf(next, op.id)!.list, bp).length
    if (op.index >= count) throw new OpError(`index ${op.index}: 0..${count - 1}`)
    next = moveInFlowTo(next, op.id, op.index, bp)
  }
  if (op.stickyCta !== undefined) {
    only('stickyCta', bp === 'phone', 'at phone: the sticky call to action is a phone pattern')
    only('stickyCta', !!el.link, 'an element with a link is a call to action (setLink first)')
    if (op.stickyCta) next = setCtaBar(next, op.id)
    else if (ctaBarOf(next) === op.id) next = setCtaBar(next, null)
  }
  commit(doc, page, next)
}

function responsivePageOp(
  doc: ArtboardDocument,
  kind: 'site' | 'app',
  op: Ops['makePageResponsive'],
): Page {
  if (kind !== 'site')
    throw new OpError(
      'makePageResponsive: websites only (an app screen is laid out when it is made)',
    )
  const page = doc.pages[pageIndex(doc, op.page)]!
  if (page.autoLayout) throw new OpError('this page is already laid out by auto layout')
  const {
    page: next,
    drift,
    worst,
  } = convertPage({ ...plain(page), height: page.height ?? doc.height }, doc.width, storedMeasure, {
    kind: 'site',
    rtl: isRtlDocument(doc),
  })
  if (drift > 2)
    throw new OpError(
      `this page cannot be laid out without moving its design (element "${worst}" by ${Math.round(drift)} px): it stays as it is`,
    )
  commit(doc, page, next)
  return next
}

export function applyLayoutOp(doc: ArtboardDocument, op: Ops[keyof Ops]): OpRecord {
  const kind = checkKind(doc)
  switch (op.op) {
    case 'setAutoLayout':
      autoLayoutOp(doc, kind, op)
      return { op: op.op, id: op.id }
    case 'setSizing':
      sizingOp(doc, kind, op)
      return { op: op.op, id: op.id }
    case 'setConstraints':
      constraintsOp(doc, kind, op)
      return { op: op.op, id: op.id }
    case 'setBreakpoint':
      breakpointOp(doc, kind, op)
      return { op: op.op, id: op.id }
    case 'makePageResponsive':
      return { op: op.op, page: responsivePageOp(doc, kind, op).id }
  }
}
