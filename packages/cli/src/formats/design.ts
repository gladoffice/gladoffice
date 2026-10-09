// SPDX-License-Identifier: Apache-2.0
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import type {
  ArtboardDocument,
  CanvasElement,
  DocKind,
  Fill,
  Page,
  Template,
  TextParagraph,
} from '../../../artboard/src/types'
import { replaceText, setParagraphs, setPlainText } from '../../../artboard/src/text/runs'
import { parseOab, serializeDoc } from '../../../artboard/src/export/oab'
import {
  createDocument,
  createImage,
  createLine,
  createPage,
  createShape,
  createText,
  docFromTemplate,
} from '../../../artboard/src/utils/factory'
import { fillFields, pageFields } from '../../../artboard/src/utils/bulk'
import { clonePageWithNewIds } from '../../../artboard/src/utils/resize'
import { loadCatalog, validateDocument } from '../../../templates/scripts/validate-core.mjs'
import type { IssueDraft } from '../check'
import { renderGroups, withFingerprint, type JsonSchema, type OpCatalog } from '../op-catalog'
import type { OpFailure } from '../op-errors'
import { templatesDir } from '../resources'
import { CliError, EXIT } from '../result'
import { didYouMean } from '../suggest'

/**
 * GladOffice designs (`.oab`, the artboard JSON project the Design, Web & App
 * and new Slides editors save): read, edit with a small op set, validate with
 * the template validator CI runs (packages/templates/scripts/validate-core.mjs)
 * and create from a template or a blank size. The document model, factory and
 * parser are the editor's own (packages/artboard/src, DOM-free modules).
 */

export type { ArtboardDocument }

// ── files ──────────────────────────────────────────────────────────────

export function parseDesign(text: string, file: string): ArtboardDocument {
  try {
    return parseOab(text)
  } catch (err) {
    throw new CliError(
      EXIT.file,
      `${file} is not a valid .oab design: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: 'run `gladoffice design check <file>` for the details',
      },
    )
  }
}

export function serializeDesign(doc: ArtboardDocument): string {
  return serializeDoc(doc)
}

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

// ── validation ─────────────────────────────────────────────────────────

interface Catalog {
  FONTS: Set<string>
  FONT_SCRIPTS: Map<string, Set<string>>
  SHAPE_IDS: Set<string>
  CATEGORIES: Set<string>
  ASSETS: { root: string; manifest: Record<string, unknown>; files: Map<string, unknown> }
}

let catalog: Catalog | undefined

/**
 * The validator's catalog: the snapshot build.mjs writes beside the bundle, or
 * in a checkout the editor and template sources validate-core reads itself.
 */
function designCatalog(): Catalog {
  if (catalog) return catalog
  const here = typeof __dirname === 'string' ? __dirname : null
  const snapshot = here ? join(here, 'design-catalog.json') : null
  if (snapshot && existsSync(snapshot)) {
    const c = JSON.parse(readFileSync(snapshot, 'utf8')) as {
      fonts: string[]
      fontScripts: Record<string, string[]>
      shapes: string[]
      categories: string[]
    }
    catalog = {
      FONTS: new Set(c.fonts),
      FONT_SCRIPTS: new Map(Object.entries(c.fontScripts).map(([f, s]) => [f, new Set(s)])),
      SHAPE_IDS: new Set(c.shapes),
      CATEGORIES: new Set(c.categories),
      ASSETS: { root: '', manifest: {}, files: new Map() },
    }
  } else {
    catalog = loadCatalog() as Catalog
  }
  return catalog
}

/** The template validator's verdict on a design; layout heuristics are warnings. */
export function checkDesign(doc: ArtboardDocument): IssueDraft[] {
  return (validateDocument(doc, designCatalog()) as string[]).map((message) => {
    const page = /^page(\d+)#/.exec(message)?.[1] ?? /^page (\d+)/.exec(message)?.[1]
    const heuristic = /likely overflows|off-page/.test(message)
    return {
      code: heuristic ? 'layout' : 'schema',
      level: heuristic ? 'warning' : 'error',
      path: page !== undefined ? `page ${page}` : 'document',
      message,
    }
  })
}

export const DESIGN_CHECKS = [
  'document schema (fields, types, colors, fills)',
  'fonts are self-hosted and cover the text scripts',
  'shape ids, line caps, image sources, links and animations',
  'text overflow and off-page elements (estimates)',
]

// ── creating ───────────────────────────────────────────────────────────

const TEMPLATE_ID = /^[a-z0-9][a-z0-9-]*$/

/** `--template <id|file.json>`: a library id (in a checkout) or a template JSON file. */
export function loadTemplate(spec: string, resolvePath: (p: string) => string): Template {
  let file: string
  if (TEMPLATE_ID.test(spec) && !spec.endsWith('.json')) {
    const dir = templatesDir()
    if (!dir) {
      throw new CliError(
        EXIT.file,
        `template "${spec}": the template library is not part of the npm package`,
        undefined,
        {
          reason: 'file_not_found',
          suggestion:
            'pass the path of a template .json (packages/templates/templates in the GladOffice repository), or use --blank WxH',
        },
      )
    }
    file = join(dir, `${spec}.json`)
    if (!existsSync(file)) {
      const ids = readdirSync(dir).map((n) => n.replace(/\.json$/, ''))
      const guess = didYouMean(spec, ids)
      throw new CliError(EXIT.file, `no template "${spec}"`, undefined, {
        reason: 'file_not_found',
        suggestion: guess ? `did you mean "${guess}"?` : 'check the id in packages/templates',
      })
    }
  } else {
    file = resolvePath(spec)
  }
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    throw new CliError(
      EXIT.file,
      `${file}: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      {
        reason: 'invalid_json',
      },
    )
  }
  const t = raw as Template
  if (
    !t ||
    !Array.isArray(t.pages) ||
    typeof t.width !== 'number' ||
    typeof t.height !== 'number'
  ) {
    throw new CliError(EXIT.usage, `${file} is not a design template`, undefined, {
      reason: 'invalid_argument',
    })
  }
  return { ...t, assetDir: join(dirname(file), '..', 'assets', 'img') } as Template & {
    assetDir: string
  }
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}

/**
 * A new document from a template (fresh ids, kind from the category) whose
 * `asset:` images are inlined as data URLs from the template library; an
 * asset that is not there becomes an empty placeholder frame.
 */
export function designFromTemplate(t: Template): {
  doc: ArtboardDocument
  missingAssets: string[]
} {
  const doc = docFromTemplate(t)
  const assetDir = (t as Template & { assetDir?: string }).assetDir
  const missingAssets: string[] = []
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'group') visit(el.children)
      if (el.type !== 'image' || !el.src.startsWith('asset:')) continue
      const name = el.src.slice('asset:'.length)
      const path = assetDir ? join(assetDir, name) : null
      if (path && /^[a-z0-9][a-z0-9-]*\.(webp|svg|png|jpg)$/.test(name) && existsSync(path)) {
        el.src = `data:${MIME[name.split('.').pop()!]};base64,${readFileSync(path).toString('base64')}`
      } else {
        missingAssets.push(name)
        el.src = ''
      }
    }
  }
  doc.pages.forEach((p) => visit(p.elements))
  return { doc, missingAssets }
}

export function blankDesign(size: string, name?: string, kind?: DocKind): ArtboardDocument {
  const m = /^(\d{2,5})x(\d{2,5})$/i.exec(size)
  const width = m ? Number(m[1]) : NaN
  const height = m ? Number(m[2]) : NaN
  if (!m || width < 50 || height < 50 || width > 20000 || height > 20000) {
    throw new CliError(
      EXIT.usage,
      `--blank expects WxH in pixels (50-20000), got "${size}"`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: 'for example --blank 1080x1080 or --blank 1920x1080',
      },
    )
  }
  const doc = createDocument({ name, width, height })
  if (kind) doc.kind = kind
  return doc
}

// ── ops ────────────────────────────────────────────────────────────────

const pageRef = z
  .union([z.number().int().min(0), z.string()])
  .describe('0-based page index or page id')
const gradient = z.object({
  type: z.enum(['linear', 'radial']),
  angle: z.number(),
  stops: z.array(z.object({ color: z.string(), offset: z.number() })).min(2),
})
const fill = z
  .union([z.string(), gradient])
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
    color: styleValue.optional(),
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
    color: z.string().optional(),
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

let designCatalogCache: OpCatalog | undefined

/** `guide design`: one entry per op with its JSON schema (generated from the zod schemas above). */
export function designOpCatalog(): OpCatalog {
  designCatalogCache ??= withFingerprint({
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
  })
  return designCatalogCache
}

function signatureOf(schema: JsonSchema): string {
  const required = new Set(schema.required ?? [])
  const fields = Object.entries(schema.properties ?? {})
    .filter(([k]) => k !== 'op')
    .map(([k]) => `${k}${required.has(k) ? '' : '?'}`)
  return `{${fields.join(', ')}}`
}

export function designGuideText(group?: string): string {
  return [
    'Design ops (gladoffice design apply --ops): a JSON array; every entry has "op".',
    'Coordinates are page pixels from the top-left; ids and page indexes come from `gladoffice design read`.',
    'Ops run in order on one copy of the document; the batch is atomic (one rejected op writes nothing).',
    'Styled text is exposed as paragraphs by design read. Use setRichText to write runs, or setText to replace them with plain text.',
    'fillFields keeps run styles when placeholders fit inside runs; a placeholder spanning runs falls back to plain text.',
    '',
    ...renderGroups(designOpCatalog(), group),
    '',
    'Element fields by type (updateElement.set / addElement.element):',
    '  text: text, fontFamily, fontSize, fontWeight, italic, underline, strike, align, lineHeight, letterSpacing, color',
    '  shape: shapeId (rect, ellipse, …), fill, stroke, strokeWidth;  line: stroke, strokeWidth, startCap, endCap',
    '  image: src (data URL or "" for a placeholder), radius, cropX, cropY, cropScale;  any: rotation, opacity, name, link',
    '`gladoffice design check` validates the result (fonts must be self-hosted families).',
  ].join('\n')
}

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

class OpError extends Error {
  constructor(
    message: string,
    readonly reason: OpFailure['reason'] = 'op_rejected',
    readonly extra: Partial<OpFailure> = {},
  ) {
    super(message)
  }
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
      if (el.type === 'shape') el.fill = op.fill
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
 * Runs a batch on a copy of `doc`. Atomic: the first rejected op stops the
 * batch and comes back as a failure with its index; the input is untouched.
 */
export function applyDesignOps(
  doc: ArtboardDocument,
  rawOps: unknown[],
): { doc: ArtboardDocument; records: DesignOpRecord[] } | { failure: OpFailure } {
  const copy = JSON.parse(JSON.stringify(doc)) as ArtboardDocument
  const records: DesignOpRecord[] = []
  for (let index = 0; index < rawOps.length; index++) {
    const raw = rawOps[index]
    const name = String((raw as { op?: unknown } | null)?.op ?? '?')
    try {
      records.push(applyOne(copy, parseOp(raw, index)))
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return {
        failure: { index, op: name, error: err.message, reason: err.reason, ...err.extra },
      }
    }
  }
  return { doc: copy, records }
}
