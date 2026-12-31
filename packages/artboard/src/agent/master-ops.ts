// SPDX-License-Identifier: Apache-2.0
/**
 * The slide master ops of the design catalog (docs/spec/agent-editors.md, Slide masters and
 * layouts): the agent reads and edits a deck's master and layouts as Slide Master view does,
 * with the same model (`doc.masters`, masters/masters.ts) and the same propagation to the
 * slides as closing the view (`propagateMasters`). DOM-free; works on a plain document or
 * an immer draft (unchanged slides keep their objects).
 */
import { current, isDraft } from 'immer'
import { z } from 'zod'
import {
  normalizeOps,
  OpError,
  opAliasIndex,
  schemaFieldError,
  type OpCatalogBody,
  type OpFailure,
} from '@gladoffice/platform/op-catalog'
import { resolveKind } from '../export/html/kind'
import { builtinLayouts, findLayout, placeholderBox, promptOf } from '../layouts/layouts'
import { withMasters } from '../masters/derive'
import { masterOf, propagateMasters } from '../masters/masters'
import type { ArtboardDocument, MasterPage, Page, PlaceholderRole, TextElement } from '../types'
import { cloneElement } from '../utils/factory'
import { uid } from '../utils/id'
import { clonePageMappingIds } from '../utils/resize'
import { pictureSummary, summarize, type ElementSummary } from './element-summary'
import type { OpRecord } from './op-common'
import { checkDesign } from './validate'

const ROLES = ['title', 'subtitle', 'body', 'body2', 'heading', 'heading2'] as const
/** the most inner ops one editMasters takes */
const MAX_INNER_OPS = 200
const layoutRef = z.string().min(1).describe('layout id or name (design read --masters)')

export const MASTER_OP_SCHEMAS = {
  editMasters: z
    .object({
      op: z.literal('editMasters'),
      ops: z
        .array(z.object({ op: z.string() }).catchall(z.unknown()))
        .min(1)
        .max(MAX_INNER_OPS)
        .describe(
          'element, arrange and format ops and setBackground; their pages are the master pages (page 0 the master, then the layouts, as design read --masters lists them)',
        ),
    })
    .describe(
      "Edit a deck's slide master and layouts as Slide Master view does; the slides follow (master shapes on every slide, placeholders moved and restyled, inherited backgrounds)",
    ),
  addLayout: z
    .object({
      op: z.literal('addLayout'),
      name: z.string().trim().min(1).max(200),
      copy: layoutRef.optional().describe('copy this layout (new ids) instead'),
      placeholders: z
        .array(z.enum(ROLES))
        .max(ROLES.length)
        .refine((roles) => new Set(roles).size === roles.length, 'each role once')
        .optional()
        .describe(
          'without copy: its placeholder roles, styled as the master\'s (default ["title"])',
        ),
    })
    .describe('Add a slide layout; returns its layout id (created) for setSlideLayout'),
  renameLayout: z
    .object({
      op: z.literal('renameLayout'),
      layout: layoutRef,
      name: z.string().trim().min(1).max(200),
    })
    .describe('Rename a slide layout'),
  removeLayout: z
    .object({ op: z.literal('removeLayout'), layout: layoutRef })
    .describe('Delete a slide layout no slide is on (a deck keeps one)'),
} as const

type MasterOp = {
  [K in keyof typeof MASTER_OP_SCHEMAS]: z.infer<(typeof MASTER_OP_SCHEMAS)[K]>
}[keyof typeof MASTER_OP_SCHEMAS]

/** a master op's record: editMasters lists its inner ops' records, the layout ops their layout id */
type MasterRecord = OpRecord & { records?: OpRecord[]; layout?: string }

/** what editMasters needs from the catalog: its ops and a batch runner */
export interface MasterEditing {
  catalog(): OpCatalogBody
  run(view: ArtboardDocument, ops: unknown[]): { records: OpRecord[] } | { failure: OpFailure }
}

/** ops that act on the whole document or link to slides: not on master pages */
const NOT_ON_MASTERS = new Set([
  'makeRamp',
  'setLink',
  'addNumberInput',
  'addResult',
  'setInteractive',
  'addFormControl',
  'setFormControl',
])

/**
 * editMasters' inner ops as a batch's (aliases resolved, a field an op lacks refused), each
 * an element, arrange or format op or setBackground
 */
function innerOps(catalog: OpCatalogBody, ops: unknown[]): { op: string }[] {
  const allowed = new Set([
    ...catalog.groups
      .filter((g) => ['elements', 'arrange', 'format'].includes(g.name))
      .flatMap((g) => g.ops)
      .filter((op) => !NOT_ON_MASTERS.has(op)),
    'setBackground',
  ])
  const normal = normalizeOps(opAliasIndex(catalog.ops), ops) as Record<string, unknown>[]
  normal.forEach((raw, i) => {
    const name = String(raw.op)
    const entry = catalog.ops.find((e) => e.op === name)
    const bad = entry?.schema && schemaFieldError(raw, entry.schema)
    if (bad)
      throw new OpError(`editMasters ops[${i}] (${name}): ${bad.message}`, bad.reason, bad.extra)
    if (!allowed.has(name))
      throw new OpError(
        `editMasters ops[${i}]: ${name} is not taken on master pages (element, arrange and format ops and setBackground)`,
      )
  })
  return normal as { op: string }[]
}

/** a master page as `design read --masters` shows it */
export interface MasterSummary {
  index: number
  id: string
  kind: MasterPage['kind']
  name: string
  layout?: string
  hidesMaster?: boolean
  ownBackground?: boolean
  /** a layout's slides, 0-based */
  slides?: number[]
  background: Page['background']
  backgroundPicture?: string
  elements: (ElementSummary & { placeholder?: string })[]
}

/** whether `doc` has slide masters: a deck, said or read from its pages (as export reads it) */
export const hasMasters = (doc: ArtboardDocument): boolean => resolveKind(doc) === 'deck'

/** A deck's master pages, those Slide Master view opens with: page 0 the master, then its layouts (then another master and its own). */
export function describeMasters(doc: ArtboardDocument): MasterSummary[] {
  const opened = withMasters(doc)
  return opened.masters!.map((m, index) => ({
    index,
    id: m.page.id,
    kind: m.kind,
    name: m.name,
    ...(m.layout ? { layout: m.layout } : {}),
    ...(m.hidesMaster ? { hidesMaster: true } : {}),
    ...(m.ownBackground ? { ownBackground: true } : {}),
    ...(m.kind === 'layout'
      ? { slides: opened.pages.flatMap((p, i) => (p.layout === m.layout ? [i] : [])) }
      : {}),
    background: m.page.background,
    ...(m.page.backgroundImage
      ? { backgroundPicture: pictureSummary(m.page.backgroundImage) }
      : {}),
    elements: m.page.elements.map((el) => ({
      ...summarize(el),
      ...(el.type === 'text' && el.placeholder ? { placeholder: el.placeholder } : {}),
    })),
  }))
}

/**
 * The master read within `limit` characters: every page, one page (`only`), or, when every
 * page is too long, the pages with their element counts and how to read one.
 */
export function readMasters(doc: ArtboardDocument, page: unknown, limit: number) {
  if (!hasMasters(doc)) throw new OpError('only a deck (Slides) has slide masters')
  const masters = describeMasters(doc)
  const only =
    page === undefined
      ? undefined
      : typeof page === 'number'
        ? page
        : masters.findIndex((m) => m.id === page)
  if (only !== undefined && !masters[only])
    throw new OpError(
      `page: a 0-based master page index or its page id (0-${masters.length - 1})`,
      'out_of_range',
      { valid_range: [0, masters.length - 1] },
    )
  const text = JSON.stringify({ masters: only === undefined ? masters : [masters[only]] })
  if (text.length <= limit) return text
  if (only !== undefined) throw new OpError('that master page is too large to read')
  return JSON.stringify({
    masters: masters.map(({ elements, ...m }) => ({ ...m, elements: elements.length })),
    note: 'Too large to read at once: read one page with masters and page N.',
  })
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function layoutPage(masters: MasterPage[], ref: string): MasterPage {
  const pages = masters.flatMap((m) =>
    m.kind === 'layout' && m.layout ? [{ id: m.layout, name: m.name, m }] : [],
  )
  const hit = findLayout(pages, ref)
  if (hit === 'ambiguous')
    throw new OpError(`layout name "${ref}" is ambiguous: give its id`, 'op_rejected', {
      available: pages.filter((p) => p.name.toLowerCase() === ref.toLowerCase()).map((p) => p.id),
    })
  if (!hit)
    throw new OpError(`no layout "${ref}"`, 'target_not_found', {
      available: pages.map((p) => p.id),
    })
  return hit.m
}

/** a new layout's placeholder: the master's of that role, else the built-in box in the master's body style */
function placeholderFor(
  doc: ArtboardDocument,
  master: MasterPage | undefined,
  role: PlaceholderRole,
) {
  const own = master?.page.elements.find(
    (el): el is TextElement => el.type === 'text' && el.placeholder === role,
  )
  if (own) return cloneElement(own) as TextElement
  const ph = builtinLayouts(doc.width, doc.height)
    .flatMap((l) => l.placeholders)
    .find((p) => p.role === role)!
  const box = placeholderBox(ph)
  box.text = promptOf(role)
  const body = master?.page.elements.find(
    (el): el is TextElement => el.type === 'text' && el.placeholder === 'body',
  )
  if (body) Object.assign(box, { fontFamily: body.fontFamily, color: body.color })
  return box
}

/** editMasters: the inner ops on the master pages, checked as a batch is */
function editMasters(
  doc: ArtboardDocument,
  masters: MasterPage[],
  given: unknown[],
  editing: MasterEditing,
): MasterRecord {
  const ops = innerOps(editing.catalog(), given)
  // the view's pages are the master pages themselves, as in Slide Master view
  const view = { ...doc, pages: masters.map((m) => m.page) }
  const at = (ref: unknown) =>
    typeof ref === 'number' ? ref : view.pages.findIndex((p) => p.id === ref)
  ops.forEach((inner, i) => {
    const hide = inner as { op: string; page?: unknown; hideGraphics?: unknown }
    if (hide.op === 'setBackground' && hide.hideGraphics !== undefined)
      if (masters[at(hide.page)]?.kind === 'master')
        throw new OpError(`editMasters ops[${i}]: hideGraphics is a layout's (the master's shapes)`)
  })
  const errors = checkDesign(view).errors
  const out = editing.run(view, ops)
  if ('failure' in out) {
    const { index, op, error, reason, ...extra } = out.failure
    throw new OpError(`editMasters ops[${index}] (${op}): ${error}`, reason, extra)
  }
  // an op may have replaced a page (a relaid-out one): the master pages are the view's
  masters.forEach((m, i) => {
    if (view.pages[i] !== m.page) m.page = view.pages[i]!
  })
  // a master page takes what a design takes (validate.ts), as a batch does
  const fresh = checkDesign(view).errors.filter((e) => !errors.includes(e))
  if (fresh.length) throw new OpError(`editMasters: ${fresh.join('; ')}`, 'op_rejected')
  // Hide background graphics on a layout: it no longer shows the master's shapes; Reset
  // Background shows them again (then hideGraphics, as setBackground applies them)
  type Background = { op: string; page?: unknown; reset?: boolean; hideGraphics?: boolean }
  for (const inner of ops as Background[]) {
    const mp = inner.op === 'setBackground' ? masters[at(inner.page)] : undefined
    if (!mp) continue
    if (inner.reset) delete mp.hidesMaster
    if (inner.hideGraphics) mp.hidesMaster = true
    else if (inner.hideGraphics === false) delete mp.hidesMaster
  }
  return { op: 'editMasters', records: out.records }
}

/** what a copy of `source` records, `ids` its elements' copies: a copy's copy has the first one's
 * source, which stays right when the layout between is deleted before a save */
function copyOf(source: MasterPage, ids: Map<string, string>): MasterPage['copyOf'] {
  const first = source.copyOf
  if (!first) return { id: source.id, elements: Object.fromEntries(ids) }
  const elements = Object.entries(first.elements).flatMap(([from, el]) => {
    const copy = ids.get(el)
    return copy ? [[from, copy]] : []
  })
  return { id: first.id, elements: Object.fromEntries(elements) }
}

export function applyMasterOp(
  doc: ArtboardDocument,
  op: MasterOp,
  editing: MasterEditing,
): MasterRecord {
  if (!hasMasters(doc))
    throw new OpError('slide masters and layouts: only a deck (Slides) has them')
  // as Slide Master view opens: a deck without masters gets them now (masters/derive.ts)
  if (!doc.masters?.length) {
    const opened = withMasters(isDraft(doc) ? current(doc) : doc)
    doc.masters = opened.masters
    doc.pages = opened.pages
    if (opened.layouts) doc.layouts = opened.layouts
  }
  const masters = doc.masters!
  const before = clone(masters)
  let record: MasterRecord
  switch (op.op) {
    case 'editMasters':
      record = editMasters(doc, masters, op.ops, editing)
      break
    case 'addLayout': {
      const used = new Set(masters.map((m) => m.layout))
      let n = 1
      while (used.has(`custom-${n}`)) n++
      const layout = `custom-${n}`
      // its own page id, never one of a layout removed before: a save onto a PowerPoint file
      // knows its layout parts by page id (pptx-mapping.md, Saving onto the original)
      const id = `glad-layout-${layout}-${uid()}`
      const master = masterOf(masters)
      const source = op.copy === undefined ? undefined : layoutPage(masters, op.copy)
      // a copy keeps its connectors and animations on its own copies
      const ids = new Map<string, string>()
      const page: Page = source
        ? clonePageMappingIds(source.page, ids)
        : {
            id,
            background: clone(master?.page.background ?? '#ffffff'),
            elements: (op.placeholders ?? ['title']).map((role) =>
              placeholderFor(doc, master, role),
            ),
          }
      const added: MasterPage = {
        id,
        name: op.name,
        kind: 'layout',
        layout,
        ...(source?.ownBackground ? { ownBackground: true } : {}),
        ...(source?.hidesMaster ? { hidesMaster: true } : {}),
        ...(source ? { copyOf: copyOf(source, ids) } : {}),
        page: { ...page, id: `${id}-page` },
      }
      // after its source, else the last layout of the first master
      const next = masters.findIndex((m) => m.kind === 'master' && m !== master)
      const at = source ? masters.indexOf(source) + 1 : next < 0 ? masters.length : next
      masters.splice(at, 0, added)
      record = { op: op.op, created: layout, page: added.page.id }
      break
    }
    case 'renameLayout': {
      const lp = layoutPage(masters, op.layout)
      // a name names one layout (findLayout refuses one two layouts share)
      const want = op.name.toLowerCase()
      if (masters.some((m) => m !== lp && m.kind === 'layout' && m.name.toLowerCase() === want))
        throw new OpError(`another layout is named "${op.name}"`)
      lp.name = op.name
      record = { op: op.op, layout: lp.layout }
      break
    }
    case 'removeLayout': {
      const lp = layoutPage(masters, op.layout)
      const on = doc.pages.flatMap((p, i) => (p.layout === lp.layout ? [i] : []))
      if (on.length)
        throw new OpError(
          `slides ${on.join(', ')} are on it: move them to another layout with setSlideLayout first`,
        )
      if (masters.filter((m) => m.kind === 'layout').length === 1)
        throw new OpError('a deck keeps at least one layout')
      masters.splice(masters.indexOf(lp), 1)
      record = { op: op.op, layout: lp.layout }
      break
    }
  }
  // as closing the view: the slides follow the edited masters
  propagateMasters(doc, before)
  return record
}
