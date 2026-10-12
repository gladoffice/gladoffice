// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import {
  didYouMean,
  OpError,
  signatureOf,
  type JsonSchema,
  type OpCatalogBody,
  type OpFailure,
} from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument, CanvasElement, DocKind, Fill, Page, TextParagraph } from '../types'
import { replaceText, setParagraphs, setPlainText } from '../text/runs'
import { createImage, createLine, createPage, createShape, createText } from '../utils/factory'
import { fillFields, pageFields } from '../utils/bulk'
import { clonePageWithNewIds } from '../utils/resize'
import { setShapeFill } from '../utils/fills'

/**
 * The design op catalog (docs/spec/ai.md, Operation catalogs): reading and editing an
 * GladOffice design (`.gladoffice`: Design, Web & App, Slides). Shared by the CLI and MCP
 * server (`gladoffice design read|apply`) and the artboard editor's agent. DOM-free and
 * Node-free: only the editor's own pure modules (model, factory, text runs).
 */

// ── reading ────────────────────────────────────────────────────────────

export interface ElementSummary {
  id: string
  type: CanvasElement['type']
  name?: string
  x: number
  y: number
  width: number
  height: number
  rotation?: number
  opacity?: number
  locked?: boolean
  hidden?: boolean
  text?: string
  paragraphs?: TextParagraph[]
  font?: string
  color?: string
  fill?: Fill
  stroke?: string
  shape?: string
  src?: string
  link?: unknown
  children?: ElementSummary[]
}

export interface PageSummary {
  index: number
  id: string
  name?: string
  height?: number
  background: Fill
  fields: string[]
  elements: ElementSummary[]
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}

/** An image source an agent can read: data URLs are summarized, not echoed. */
function srcSummary(src: string): string {
  if (!src) return '(placeholder)'
  const data = /^data:([^;,]+)[^,]*,/.exec(src)
  if (data)
    return `${data[1]} data URL (${Math.round(((src.length - data[0].length) * 0.75) / 1024)} KB)`
  return src
}

function summarize(el: CanvasElement): ElementSummary {
  const out: ElementSummary = {
    id: el.id,
    type: el.type,
    ...(el.name ? { name: el.name } : {}),
    x: round(el.x),
    y: round(el.y),
    width: round(el.width),
    height: round(el.height),
    ...(el.rotation ? { rotation: round(el.rotation) } : {}),
    ...(el.opacity !== 1 ? { opacity: el.opacity } : {}),
    ...(el.locked ? { locked: true } : {}),
    ...(el.hidden ? { hidden: true } : {}),
    ...(el.link ? { link: el.link } : {}),
  }
  switch (el.type) {
    case 'text':
      out.text = el.text
      if (el.paragraphs) out.paragraphs = el.paragraphs
      out.font = `${el.fontFamily} ${el.fontSize}px ${el.fontWeight}${el.italic ? ' italic' : ''}`
      out.color = el.color
      break
    case 'shape':
      out.shape = el.shapeId
      out.fill = el.fill
      if (el.strokeWidth > 0 && el.stroke) out.stroke = el.stroke
      break
    case 'line':
      out.stroke = el.stroke
      break
    case 'image':
      out.src = srcSummary(el.src)
      break
    case 'group':
      out.children = el.children.map(summarize)
      break
  }
  return out
}

export interface DesignSummary {
  name: string
  kind: DocKind
  width: number
  height: number
  pages: PageSummary[]
  pageCount: number
  elementCount: number
  fields: string[]
}

export function describeDesign(doc: ArtboardDocument, only?: number): DesignSummary {
  let elementCount = 0
  const count = (els: CanvasElement[]) => {
    for (const el of els) {
      elementCount++
      if (el.type === 'group') count(el.children)
    }
  }
  doc.pages.forEach((p) => count(p.elements))
  const fields = new Set<string>()
  const pages = doc.pages.map((p, index): PageSummary => {
    const pf = pageFields(p)
    pf.forEach((f) => fields.add(f))
    return {
      index,
      id: p.id,
      ...(p.name ? { name: p.name } : {}),
      ...(p.height !== undefined ? { height: p.height } : {}),
      background: p.background,
      fields: pf,
      elements: p.elements.map(summarize),
    }
  })
  return {
    name: doc.name,
    kind: doc.kind ?? 'design',
    width: doc.width,
    height: doc.height,
    pages: only === undefined ? pages : pages.filter((p) => p.index === only),
    pageCount: doc.pages.length,
    elementCount,
    fields: [...fields],
  }
}

// ── ops ────────────────────────────────────────────────────────────────

const pageRef = z
  .union([z.number().int().min(0), z.string()])
  .describe('0-based page index or page id')
/** a plain colour, nothing a stylesheet could load (as .gladoffice files take them) */
const color = z
  .string()
  .regex(/^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\)|[a-z]+)$/i)
  .describe('a CSS color (#rrggbb, rgba(), transparent)')
const gradient = z.object({
  type: z.enum(['linear', 'radial']),
  angle: z.number(),
  stops: z.array(z.object({ color, offset: z.number() })).min(2),
})
const fill = z
  .union([color, gradient])
  .describe('a CSS color (#rrggbb, rgba(), transparent) or a gradient')
const elementId = z.string().describe('element id from `design read`')
const styleValue = z
  .string()
  .min(1)
  .regex(/^[^;"'\\{}<>]+$/)
const textRun = z
  .object({
    text: z.string(),
    fontFamily: styleValue.optional(),
    fontSize: z.number().min(2).max(800).optional(),
    fontWeight: z.number().min(1).max(1000).optional(),
    italic: z.boolean().optional(),
    underline: z.boolean().optional(),
    strike: z.boolean().optional(),
    color: color.optional(),
    letterSpacing: z.number().optional(),
  })
  .strict()
const paragraphs = z
  .array(z.object({ runs: z.array(textRun) }).strict())
  .min(1)
  .describe(
    'paragraphs of runs; styles override the text box base style and paragraphs join with \\n',
  )

/** Fields any element takes; type-specific fields (fontSize, shapeId, stroke, …) pass through. */
const newElement = z
  .object({
    type: z.enum(['text', 'shape', 'image', 'line']),
    id: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    text: z.string().optional(),
    fill: fill.optional(),
    color: color.optional(),
  })
  .catchall(z.unknown())

const OP_SCHEMAS = {
  addElement: z
    .object({
      op: z.literal('addElement'),
      page: pageRef,
      element: newElement,
      index: z.number().int().min(0).optional().describe('stacking position (default: on top)'),
    })
    .describe(
      'Add a text, shape, image or line; unset fields take the editor defaults. Returns the new id',
    ),
  updateElement: z
    .object({
      op: z.literal('updateElement'),
      id: elementId,
      set: z
        .record(z.string(), z.unknown())
        .describe('fields to overwrite (not id, type or children)'),
    })
    .describe('Overwrite fields of an element (fontSize, fontFamily, align, shapeId, opacity, …)'),
  removeElement: z
    .object({ op: z.literal('removeElement'), id: elementId })
    .describe('Delete an element (a group with its children)'),
  setText: z
    .object({ op: z.literal('setText'), id: elementId, text: z.string().min(1) })
    .describe('Replace text in the box base style, clearing run overrides (\\n for line breaks)'),
  setRichText: z
    .object({ op: z.literal('setRichText'), id: elementId, paragraphs })
    .describe(
      'Replace styled paragraphs and synchronize the plain-text mirror; adjacent equal runs merge',
    ),
  setFill: z
    .object({
      op: z.literal('setFill'),
      id: elementId.optional(),
      page: pageRef.optional(),
      fill,
    })
    .describe(
      'Color an element (shape fill, text color, line stroke) or, with page, a page background',
    ),
  move: z
    .object({
      op: z.literal('move'),
      id: elementId,
      x: z.number().optional(),
      y: z.number().optional(),
      dx: z.number().optional(),
      dy: z.number().optional(),
    })
    .describe('Move an element to x/y or by dx/dy (px; group children are relative to the group)'),
  resize: z
    .object({
      op: z.literal('resize'),
      id: elementId,
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
    })
    .describe('Set the width and/or height of an element (px, top-left stays put)'),
  addPage: z
    .object({
      op: z.literal('addPage'),
      after: pageRef.optional().describe('insert after this page (default: at the end)'),
      duplicate: pageRef.optional().describe('copy this page (fresh ids) instead of a blank one'),
      background: fill.optional(),
      name: z.string().optional(),
    })
    .describe('Add a blank page or a copy of a page. Returns the new page id'),
  removePage: z
    .object({ op: z.literal('removePage'), page: pageRef })
    .describe('Delete a page (a document keeps at least one)'),
  fillFields: z
    .object({
      op: z.literal('fillFields'),
      values: z
        .record(z.string(), z.string())
        .describe('{ "Field": "value" }, names case-insensitive'),
      page: pageRef.optional().describe('only this page (default: every page)'),
    })
    .describe('Replace {{Field}} placeholders in text; unknown fields stay as they are'),
} as const

export type DesignOpName = keyof typeof OP_SCHEMAS
const OP_NAMES = Object.keys(OP_SCHEMAS) as DesignOpName[]

const GROUPS: { name: string; summary: string; ops: DesignOpName[] }[] = [
  {
    name: 'elements',
    summary: 'add, change and remove elements',
    ops: [
      'addElement',
      'updateElement',
      'removeElement',
      'setText',
      'setRichText',
      'setFill',
      'move',
      'resize',
    ],
  },
  { name: 'pages', summary: 'add, copy and remove pages', ops: ['addPage', 'removePage'] },
  { name: 'content', summary: 'template placeholders', ops: ['fillFields'] },
]

let catalogCache: OpCatalogBody | undefined

/** The design catalog without the CLI's fingerprint: one entry per op with its JSON schema. */
export function designOpCatalogBody(): OpCatalogBody {
  catalogCache ??= {
    domain: 'design',
    groups: GROUPS.map((g) => ({ name: g.name, summary: g.summary, ops: [...g.ops] })),
    ops: OP_NAMES.map((op) => {
      const schema = z.toJSONSchema(OP_SCHEMAS[op], { io: 'input' }) as JsonSchema
      return {
        op,
        group: GROUPS.find((g) => g.ops.includes(op))!.name,
        signature: signatureOf(schema),
        note: OP_SCHEMAS[op].description,
        schema,
      }
    }),
  }
  return catalogCache
}

/** The introduction of `guide design`, before the op list. */
export const DESIGN_GUIDE_INTRO = [
  'Design ops (gladoffice design apply --ops): a JSON array; every entry has "op".',
  'Coordinates are page pixels from the top-left; ids and page indexes come from `gladoffice design read`.',
  'Ops run in order on one copy of the document; the batch is atomic (one rejected op writes nothing).',
  'Styled text is exposed as paragraphs by design read. Use setRichText to write runs, or setText to replace them with plain text.',
  'fillFields keeps run styles when placeholders fit inside runs; a placeholder spanning runs falls back to plain text.',
]

/** The element field reference of `guide design`, after the op list. */
export const DESIGN_ELEMENT_FIELDS = [
  'Element fields by type (updateElement.set / addElement.element):',
  '  text: text, fontFamily, fontSize, fontWeight, italic, underline, strike, align, lineHeight, letterSpacing, color',
  '  shape: shapeId (rect, ellipse, …), fill, stroke, strokeWidth;  line: stroke, strokeWidth, startCap, endCap',
  '  image: src (data URL or "" for a placeholder), radius, cropX, cropY, cropScale;  any: rotation, opacity, name, link',
]

interface Located {
  el: CanvasElement
  list: CanvasElement[]
  page: Page
}

function locate(doc: ArtboardDocument, id: string): Located | null {
  const walk = (list: CanvasElement[], page: Page): Located | null => {
    for (const el of list) {
      if (el.id === id) return { el, list, page }
      if (el.type === 'group') {
        const hit = walk(el.children, page)
        if (hit) return hit
      }
    }
    return null
  }
  for (const page of doc.pages) {
    const hit = walk(page.elements, page)
    if (hit) return hit
  }
  return null
}

function allIds(doc: ArtboardDocument): string[] {
  const ids: string[] = []
  const walk = (list: CanvasElement[]) => {
    for (const el of list) {
      ids.push(el.id)
      if (el.type === 'group') walk(el.children)
    }
  }
  doc.pages.forEach((p) => walk(p.elements))
  return ids
}

function pageIndex(doc: ArtboardDocument, ref: number | string): number {
  const index = typeof ref === 'number' ? ref : doc.pages.findIndex((p) => p.id === ref)
  if (typeof ref === 'number' && (ref < 0 || ref >= doc.pages.length)) {
    throw new OpError(`page ${ref} out of range (0-${doc.pages.length - 1})`, 'out_of_range', {
      valid_range: [0, doc.pages.length - 1],
    })
  }
  if (index < 0) {
    throw new OpError(`no page "${ref}"`, 'target_not_found', {
      available: doc.pages.map((p) => p.id),
    })
  }
  return index
}

function element(doc: ArtboardDocument, id: string): Located {
  const hit = locate(doc, id)
  if (hit) return hit
  const ids = allIds(doc)
  const guess = didYouMean(id, ids)
  throw new OpError(`no element "${id}"`, 'target_not_found', {
    available: ids.slice(0, 50),
    ...(guess ? { did_you_mean: guess } : {}),
  })
}

const FACTORY = { text: createText, shape: createShape, image: createImage, line: createLine }
const PROTECTED = new Set(['id', 'type', 'children'])

export interface DesignOpRecord {
  op: DesignOpName
  id?: string
  page?: string
  created?: string
  changed?: number
}

type Op = { [K in DesignOpName]: z.infer<(typeof OP_SCHEMAS)[K]> }[DesignOpName]

function parseOp(raw: unknown, index: number): Op {
  const name = (raw as { op?: unknown } | null)?.op
  if (typeof name !== 'string' || !(name in OP_SCHEMAS)) {
    const guess = typeof name === 'string' ? didYouMean(name, OP_NAMES) : undefined
    throw Object.assign(
      new OpError(
        `unknown op "${String(name)}". Supported ops: [${OP_NAMES.join(', ')}]`,
        'unknown_op',
        {
          supported: [...OP_NAMES],
          ...(guess ? { did_you_mean: guess } : {}),
        },
      ),
      { index },
    )
  }
  const parsed = OP_SCHEMAS[name as DesignOpName].safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!
    const where = issue.path.length ? issue.path.join('.') : name
    throw new OpError(`${where}: ${issue.message}`, 'op_rejected', {
      usage: `Usage: ${name} ${signatureOf(z.toJSONSchema(OP_SCHEMAS[name as DesignOpName], { io: 'input' }) as JsonSchema)}`,
    })
  }
  return parsed.data as Op
}

function applyOne(doc: ArtboardDocument, op: Op): DesignOpRecord {
  switch (op.op) {
    case 'addElement': {
      const page = doc.pages[pageIndex(doc, op.page)]!
      const { type, id, ...fields } = op.element
      if (id !== undefined && locate(doc, id)) {
        throw new OpError(`element id "${id}" is already used`)
      }
      const el = FACTORY[type](fields as never)
      if (id !== undefined) el.id = id
      const at =
        op.index === undefined ? page.elements.length : Math.min(op.index, page.elements.length)
      page.elements.splice(at, 0, el)
      return { op: op.op, page: page.id, created: el.id }
    }
    case 'updateElement': {
      const { el } = element(doc, op.id)
      const bad = Object.keys(op.set).filter((k) => PROTECTED.has(k))
      if (bad.length) throw new OpError(`cannot set ${bad.join(', ')} with updateElement`)
      Object.assign(el, op.set)
      return { op: op.op, id: el.id }
    }
    case 'removeElement': {
      const { el, list } = element(doc, op.id)
      list.splice(list.indexOf(el), 1)
      return { op: op.op, id: el.id }
    }
    case 'setText': {
      const { el } = element(doc, op.id)
      if (el.type !== 'text') throw new OpError(`element "${op.id}" is a ${el.type}, not text`)
      setPlainText(el, op.text)
      return { op: op.op, id: el.id }
    }
    case 'setRichText': {
      const { el } = element(doc, op.id)
      if (el.type !== 'text') throw new OpError(`element "${op.id}" is a ${el.type}, not text`)
      setParagraphs(el, op.paragraphs)
      return { op: op.op, id: el.id }
    }
    case 'setFill': {
      if ((op.id === undefined) === (op.page === undefined)) {
        throw new OpError('give exactly one of id or page')
      }
      if (op.page !== undefined) {
        const page = doc.pages[pageIndex(doc, op.page)]!
        page.background = op.fill
        return { op: op.op, page: page.id }
      }
      const { el } = element(doc, op.id!)
      const solid = typeof op.fill === 'string' ? op.fill : null
      if (el.type === 'shape') setShapeFill(el, op.fill)
      else if (el.type === 'text' && solid) el.color = solid
      else if (el.type === 'line' && solid) el.stroke = solid
      else
        throw new OpError(
          `a ${el.type} element takes ${el.type === 'image' || el.type === 'group' ? 'no fill' : 'a solid color only'}`,
        )
      return { op: op.op, id: el.id }
    }
    case 'move': {
      const { el } = element(doc, op.id)
      if (op.x === undefined && op.y === undefined && op.dx === undefined && op.dy === undefined) {
        throw new OpError('give x/y or dx/dy')
      }
      el.x = (op.x ?? el.x) + (op.dx ?? 0)
      el.y = (op.y ?? el.y) + (op.dy ?? 0)
      return { op: op.op, id: el.id }
    }
    case 'resize': {
      const { el } = element(doc, op.id)
      if (op.width === undefined && op.height === undefined)
        throw new OpError('give width and/or height')
      if (op.width !== undefined) el.width = op.width
      if (op.height !== undefined) {
        el.height = op.height
        if (el.type === 'text') el.autoHeight = false
      }
      return { op: op.op, id: el.id }
    }
    case 'addPage': {
      const page =
        op.duplicate !== undefined
          ? clonePageWithNewIds(doc.pages[pageIndex(doc, op.duplicate)]!)
          : createPage(op.background ?? '#ffffff')
      if (op.duplicate !== undefined && op.background !== undefined) page.background = op.background
      if (op.name !== undefined) page.name = op.name
      const at = op.after === undefined ? doc.pages.length : pageIndex(doc, op.after) + 1
      doc.pages.splice(at, 0, page)
      return { op: op.op, created: page.id }
    }
    case 'removePage': {
      const index = pageIndex(doc, op.page)
      if (doc.pages.length === 1) throw new OpError('a design keeps at least one page')
      const [page] = doc.pages.splice(index, 1)
      return { op: op.op, page: page!.id }
    }
    case 'fillFields': {
      const pages = op.page === undefined ? doc.pages : [doc.pages[pageIndex(doc, op.page)]!]
      let changed = 0
      const visit = (list: CanvasElement[]) => {
        for (const el of list) {
          if (el.type === 'group') visit(el.children)
          else if (el.type === 'text') {
            const before = el.text
            replaceText(el, (text) => fillFields(text, op.values))
            if (el.text !== before) changed++
          }
        }
      }
      pages.forEach((p) => visit(p.elements))
      return { op: op.op, changed }
    }
  }
}

/**
 * Runs a batch on `doc` itself (a plain object or an immer draft). The first
 * rejected op stops the batch and comes back as a failure with its index; ops
 * before it have changed `doc`, so callers discard it (the copy or the draft).
 */
export function applyDesignOpsInPlace(
  doc: ArtboardDocument,
  rawOps: unknown[],
): { records: DesignOpRecord[] } | { failure: OpFailure } {
  const records: DesignOpRecord[] = []
  for (let index = 0; index < rawOps.length; index++) {
    const raw = rawOps[index]
    const name = String((raw as { op?: unknown } | null)?.op ?? '?')
    try {
      records.push(applyOne(doc, parseOp(raw, index)))
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return {
        failure: { index, op: name, error: err.message, reason: err.reason, ...err.extra },
      }
    }
  }
  return { records }
}

/**
 * The validator errors in `after` that `before` did not have: a batch must not make a
 * design invalid, but may leave the errors it found. Page numbers are ignored, since a
 * batch may add or remove pages before an old error.
 */
export function newErrors(before: string[], after: string[]): string[] {
  const key = (e: string) => e.replace(/\bpage ?\d+/g, 'page')
  const left = new Map<string, number>()
  for (const e of before) left.set(key(e), (left.get(key(e)) ?? 0) + 1)
  return after.filter((e) => {
    const n = left.get(key(e)) ?? 0
    left.set(key(e), n - 1)
    return n <= 0
  })
}

/**
 * Runs a batch on a copy of `doc`. Atomic: the first rejected op stops the
 * batch and comes back as a failure with its index; the input is untouched.
 */
export function applyDesignOps(
  doc: ArtboardDocument,
  rawOps: unknown[],
): { doc: ArtboardDocument; records: DesignOpRecord[] } | { failure: OpFailure } {
  const copy = JSON.parse(JSON.stringify(doc)) as ArtboardDocument
  const result = applyDesignOpsInPlace(copy, rawOps)
  return 'failure' in result ? result : { doc: copy, records: result.records }
}
