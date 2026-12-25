// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Node as PmDocNode, Schema } from '@tiptap/pm/model'
import { EditorState, type Transaction } from '@tiptap/pm/state'
import type { Step } from '@tiptap/pm/transform'
import { recordedChanges, UNTRACKED_NOTE } from './held-marks'
import { isTrackedDeleted } from './doc-utils'
import { styleOpDefs, type AiStyleAccess } from './style-ops'
import { tableOpDefs } from './table-ops'
import { loadedPlace, moreOpDefs } from './more-op-catalog'
import type { PendingNumberingPort } from '../editor/pending-numbering'
import { MAKES_3D, model3dOpDefs } from './model3d-op-catalog'
import { FEATURE_3D } from '@gladoffice/platform/features'
import { normalizeOps, opAliasIndex } from '@gladoffice/platform/op-catalog'
import { safeLinkHref } from '../editor/link-actions'
import {
  FONT_KEYS,
  PARA_KEYS,
  IMAGE_KEYS,
  PICTURE_WRAPS,
  validateShape,
  present,
  normalizeHex,
  checkHex,
  isPositiveOrNull,
  validateFontFields,
  validateParagraphFields,
  validateAfterBlockIndex,
} from './ops/validate'
import {
  topLevelBlocks,
  matchTarget,
  scopedRange,
  paragraphsIn,
  targetOf,
  changedAttrs,
  markChanged,
} from './ops/targets'
import {
  runSetFont,
  runSetParagraphFormat,
  runSetParagraphAttrs,
  runStepIndent,
  runStepHangingIndent,
  runSetHeadingLevel,
  runSetOutlineLevel,
  runSetMatchedFont,
  runSetLink,
  runChangeCase,
  runDeleteBlocks,
  runMoveBlocks,
  runSetList,
  runClearList,
  runSetImageProperties,
  runInsertToc,
} from './ops/runners'
import { frozenSelectionRange, summarize, receipt, changedBlocksLine, failure } from './ops/report'
import { atIndexes, carryNumbers } from './block-numbers'
import { idTargetError, withIdIndexes, type ParaIdLookup } from './block-ids'
export { MIN_FONT_SIZE_PT, MAX_FONT_SIZE_PT } from './ops/validate'
export type { TopBlock } from './ops/targets'

/**
 * Canonical edit ops for the document. The model (apply_ops) and, later, the
 * ribbon issue the same flat `{ op, target, ...fields }` records: a registry
 * validates the whole batch up front and applies it as one ProseMirror
 * transaction, so one undo reverts the batch. Fields are patches: a present
 * key sets the property, null clears it, an absent key leaves it untouched.
 * The docx round trip is untouched — changed nodes become dirty via the normal
 * signature comparison and regenerate on save; docxIndex anchors are never
 * modified here.
 */

// ---- target ----

/** All given conditions filter with AND; at least one condition is required */
export interface Target {
  /** 'image' matches protected image blocks (docProtected + blockType image), for setImageProperties also text blocks with pictures in their runs; 'table' matches native (editable) tables */
  nodeType?: 'docHeading' | 'docParagraph' | 'docListItem' | 'image' | 'table'
  /** Restrict heading level (only with nodeType: 'docHeading') */
  headingLevel?: number
  /** The block's plain text contains this substring (case-sensitive unless matchCase: false) */
  containsText?: string
  matchCase?: boolean
  /** By block index (the index output by buildDocumentContext, 0-based, current PM doc top-level order) */
  blockIndexes?: number[]
  /** By stable block id (w14:paraId, 8 hex digits, from docs read); resolved through OpContext.paraIdOf */
  id?: string | string[]
  /** 'selection' = only blocks covered by the current selection (run-level ops narrow to the selected characters); default = whole document */
  scope?: 'selection' | 'document'
  /** explicit ProseMirror range standing in for the selection (UI callers that captured a range earlier) */
  range?: { from: number; to: number }
}

export interface FontFields {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  color?: string | null
  highlight?: string | null
  /** points */
  fontSize?: number | null
  fontFamily?: string | null
  baseline?: 'superscript' | 'subscript' | 'none' | null
  link?: { url: string } | null
}

export interface ParagraphFields {
  align?: 'left' | 'center' | 'right' | 'justify' | null
  lineSpacing?: number | null
  indentLeft?: number | null
  indentRight?: number | null
  /** twips; positive = first-line indent, negative = hanging indent */
  indentFirstLine?: number | null
  spaceBefore?: number | null
  spaceAfter?: number | null
  pageBreakBefore?: boolean
  shadingFill?: string | null
  /** Paragraph borders, a subset of "tblr" */
  borders?: string | null
}

export interface Op {
  op: string
  target?: Target
  [key: string]: unknown
}

/** text outside the body that findReplace does not change, named for the model */
export interface FindPlace {
  name: string
  text: string
}

export interface OpContext {
  /** numbering context so converted list items join real docx numbering on save */
  numIds?: { bullet: string | null; ordered: string | null } | null
  /** record the batch's changes as tracked revisions under this author */
  track?: { author: string } | null
  /**
   * Selection frozen when the model last saw the doc. scope:'selection'
   * resolves against this instead of the live selection, so the user clicking
   * elsewhere mid-run cannot retarget the op. from/to (PM positions) keep a
   * partial selection character-precise; without them the block range is used.
   */
  selection?: {
    startIndex: number
    endIndex: number
    from?: number
    to?: number
    cells?: boolean
  } | null
  /** who issues the batch: the model (default) or the app's own UI (ribbon, shortcuts, dialogs) */
  source?: 'ai' | 'ui'
  /** flag changed blocks with the yellow AI highlight (default: only for source 'ai') */
  markAi?: boolean
  /** validate and plan only; nothing is dispatched */
  dryRun?: boolean
  /** style catalog for applyStyle (ids, heading levels, pending define_style entries) */
  styles?: AiStyleAccess
  /** pending list numbering for defineList / editListLevel / setNumberingValue */
  lists?: PendingNumberingPort
  /** text column width (px) of the section holding a top-level block, for table AutoFit / Distribute */
  contentWidthPx?: (blockIndex: number) => number | null
  /** the opened file's w14:paraId by docxIndex, for { id } targets (docs/spec/agent-editors.md, Docs block ids) */
  paraIdOf?: ParaIdLookup
  /** headers, footers, notes and comments, for findReplace over the whole document */
  outsideBody?: () => FindPlace[]
  /** twips of one line for "1line" in the section holding a top-level block (default 240) */
  lineUnitTwips?: (blockIndex: number) => number | null
  /** the Normal style's size, the unit of left and right characters (default: the run's) */
  normalSizeHalfPoints?: number
}

export interface OpResult {
  op: string
  matched: number
  changed: number
  skippedProtected: number
  /** targets skipped because the text is a pending tracked deletion */
  skippedDeleted?: number
  detail?: string
  /** for the model only (English): what an op without a target made, in place of the changed blocks */
  report?: string | (() => string)
}

export interface ExecuteOutcome {
  ok: boolean
  results: OpResult[]
  /** every op's result, for the model */
  summary: string
  /** the step summary for the dock: the summary, or one line for a long batch */
  receipt?: string
  error?: string
  /** one line per op, in order (always on success, alone on dryRun) */
  plan?: string[]
  /** for the model only (English): per targeted op, the top-level blocks it changed */
  blockReport?: string
}

// ---- registry ----

export interface SelRange {
  from: number
  to: number
  /** several table cells are selected: from and to hold only the first cell */
  cells?: boolean
}

export interface RunEnv {
  tr: Transaction
  schema: Schema
  sel: SelRange
  ctx: OpContext
  editor: Editor
}

export interface OpDef {
  name: string
  /** one-line usage: listed in the tool description, appended to validation errors */
  signature: string
  /** keys allowed besides op / target */
  keys: readonly string[]
  /** target is required (default), optional, or not accepted */
  target: 'required' | 'optional' | 'none'
  /** UI-only: never listed for the model, rejected as unknown when the source is the model */
  hidden?: boolean
  /** alias field → the field it stands for (docs/spec/agent-editors.md, Op aliases) */
  fieldAliases?: Record<string, string>
  validate(op: Op, where: string): string | null
  apply(op: Op, env: RunEnv): OpResult
}

const REGISTRY = new Map<string, OpDef>()

function register(def: OpDef): void {
  REGISTRY.set(def.name, def)
}

/** an op the model may call: not UI-only, and one that makes 3D content only with `with3d` */
const offered = (d: OpDef, with3d = FEATURE_3D) =>
  !d.hidden && (with3d || !MAKES_3D.includes(d.name))

const callable = (with3d = FEATURE_3D) => [...REGISTRY.values()].filter((d) => offered(d, with3d))

/**
 * ops the model may call; the ones that make 3D content only with `with3d`
 * (docs/spec/scene3d.md, Feature switch)
 */
export function opNames(with3d = FEATURE_3D): string[] {
  return callable(with3d).map((d) => d.name)
}

export function opSignatures(with3d = FEATURE_3D): string[] {
  return callable(with3d).map((d) => d.signature)
}

export function opCatalog(
  with3d = FEATURE_3D,
): Pick<OpDef, 'name' | 'signature' | 'keys' | 'target' | 'fieldAliases'>[] {
  return callable(with3d).map((d) => ({
    name: d.name,
    signature: d.signature,
    keys: d.keys,
    target: d.target,
    ...(d.fieldAliases ? { fieldAliases: d.fieldAliases } : {}),
  }))
}

/** target.nodeType as agents write it → the editor's node name */
const NODE_TYPE_ALIASES: Record<string, Target['nodeType']> = {
  heading: 'docHeading',
  paragraph: 'docParagraph',
  listItem: 'docListItem',
}

/**
 * A batch with each op in its canonical form (docs/spec/agent-editors.md, Op aliases):
 * another casing of an op name, field aliases, and nodeType heading / paragraph / listItem.
 */
export function canonicalDocOps(ops: unknown): unknown {
  if (!Array.isArray(ops)) return ops
  const index = opAliasIndex(
    [...REGISTRY.values()].map((d) => ({ op: d.name, fieldAliases: d.fieldAliases })),
  )
  return normalizeOps(index, ops).map((raw: unknown) => {
    const target = (raw as Op | null)?.target as Target | undefined
    const nodeType = target && NODE_TYPE_ALIASES[target.nodeType as string]
    return nodeType ? { ...(raw as Op), target: { ...target, nodeType } } : raw
  })
}

// ---- op definitions ----

const FONT_SIGNATURE_FIELDS =
  'bold?, italic?, underline?, strike?, color?: "#RRGGBB"|null, highlight?, fontSize?: pt(1-1638)|null, fontFamily?: string|null, baseline?: "superscript"|"subscript"|"none"|null, link?: {url}|null, doubleStrike?, caps?: "all"|"small"|"none", hidden?, scale?: %, spacing?: pt (<0 condensed), position?: pt (<0 lowered), kerning?: pt 0-1638 (0 off)'

register({
  name: 'setFont',
  signature: `{ op: "setFont", target, ${FONT_SIGNATURE_FIELDS} }  // run-level style of the targeted blocks (only the selected characters when the target is a partial selection); a present field is set, null clears it, absent fields stay; fontFamily applies to its own script slot (an East Asian font keeps the run's Latin font and vice versa)`,
  keys: FONT_KEYS,
  target: 'required',
  validate(op, where) {
    return validateShape(op, this, where) ?? validateFontFields(op, where)
  },
  apply: runSetFont,
})

register({
  name: 'setMatchedFont',
  signature: `{ op: "setMatchedFont", text, matchCase?, target?, ${FONT_SIGNATURE_FIELDS} }  // character-level: styles only the occurrences of text (not the whole block); target narrows the scanned blocks, omitted = whole document`,
  keys: ['text', 'matchCase', ...FONT_KEYS],
  target: 'optional',
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if (typeof op.text !== 'string' || op.text === '') return `${where}: text must not be empty`
    if (op.matchCase !== undefined && typeof op.matchCase !== 'boolean') {
      return `${where}: matchCase must be a boolean`
    }
    return validateFontFields(op, where)
  },
  apply: runSetMatchedFont,
})

register({
  name: 'setLink',
  signature:
    '{ op: "setLink", url: string|null, text?, matchCase?, occurrence?: n(1-based), linkedTo?, tooltip?, target? }  // url http(s)://, mailto: or #Bookmark; null removes the whole link. Links the text (occurrence n = nth per paragraph), or the existing links to linkedTo, else the whole target (selected characters for scope "selection")',
  keys: ['url', 'text', 'matchCase', 'linkedTo', 'occurrence', 'tooltip'],
  target: 'optional',
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if (op.url !== null && !safeLinkHref(op.url))
      return `${where}: url must be an http(s):// or mailto: address or #BookmarkName (or null to remove the link)`
    if (op.text !== undefined && (typeof op.text !== 'string' || op.text === ''))
      return `${where}: text must be a non-empty string`
    if (op.linkedTo !== undefined && (typeof op.linkedTo !== 'string' || op.linkedTo === ''))
      return `${where}: linkedTo must be a non-empty string`
    if (op.text !== undefined && op.linkedTo !== undefined)
      return `${where}: give text or linkedTo, not both`
    if (op.text === undefined && op.linkedTo === undefined && op.target === undefined)
      return `${where}: give text, linkedTo or a target`
    if (op.matchCase !== undefined && typeof op.matchCase !== 'boolean')
      return `${where}: matchCase must be a boolean`
    if (
      op.occurrence !== undefined &&
      !(Number.isInteger(op.occurrence) && Number(op.occurrence) >= 1)
    )
      return `${where}: occurrence must be a positive integer`
    if (op.tooltip !== undefined && op.tooltip !== null && typeof op.tooltip !== 'string')
      return `${where}: tooltip must be a string or null`
    return null
  },
  apply: runSetLink,
})

const CASE_MODES = ['upper', 'lower', 'title', 'sentence', 'toggle', 'halfWidth', 'fullWidth']

register({
  name: 'changeCase',
  signature:
    '{ op: "changeCase", target, mode: "upper"|"lower"|"title"|"sentence"|"toggle"|"halfWidth"|"fullWidth" }  // Change Case of the target (selected characters for a partial selection), formatting kept; title = Capitalize Each Word',
  keys: ['mode'],
  target: 'required',
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if (!CASE_MODES.includes(String(op.mode)))
      return `${where}: mode must be one of ${CASE_MODES.join(', ')}`
    return null
  },
  apply: runChangeCase,
})

register({
  name: 'setParagraphFormat',
  signature:
    '{ op: "setParagraphFormat", target, align?: "left"|"center"|"right"|"justify"|null, lineSpacing?: n(multiple of single, >0), indentLeft?, indentRight?, indentFirstLine?: twips(any)|"1cm"|null, spaceBefore?, spaceAfter?: twips(≥0)|"12pt"|null, pageBreakBefore?: boolean, shadingFill?: "#RRGGBB"|null, borders?: subset of "tblr"|null, dropCap?: { type: "drop"|"margin", lines?: n(1-10 lines) }|null, direction?: "ltr"|"rtl", lineExact?, lineAtLeast?: twips(20-31680)|"18pt", keepNext?, keepLines?, widowControl?, suppressLineNumbers?: boolean|null, outlineLevel?: n(0-9 level) }  // paragraph format of the targeted blocks (whole blocks, even for a partial selection); lengths are twips (1440 = 1 in) or a string with a unit ("12pt", "0.5cm", "0.25in", "16px"), lineSpacing a multiple, lineExact / lineAtLeast a fixed or minimum line height (one of the three); direction rtl = right-to-left paragraph (Arabic, Hebrew), left/right alignment swaps sides as the ribbon does; keepNext = keep with next, keepLines = keep lines together, null = the style\'s value; outlineLevel 1-9 makes a body paragraph an outline level for the navigation pane and table of contents without a heading style, 0 = body text (a styled heading\'s level is setHeadingLevel); indentFirstLine positive = first-line indent, negative = hanging; indents also take characters ("2ch", the CJK "first line 2 characters", saved as w:firstLineChars) and spaceBefore / spaceAfter lines ("0.5line", saved as w:beforeLines)',
  keys: PARA_KEYS,
  target: 'required',
  // defineStyle's spelling of the same field
  fieldAliases: { firstLineIndent: 'indentFirstLine' },
  validate(op, where) {
    return validateShape(op, this, where) ?? validateParagraphFields(op, where)
  },
  apply: runSetParagraphFormat,
})

register({
  name: 'setHeadingLevel',
  signature:
    '{ op: "setHeadingLevel", target, level: n(0-6 level) }  // 0 = demote to body paragraph',
  keys: ['level'],
  target: 'required',
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if (!Number.isInteger(op.level) || Number(op.level) < 0 || Number(op.level) > 6) {
      return `${where}: level must be an integer between 0 and 6`
    }
    return null
  },
  apply: runSetHeadingLevel,
})

register({
  name: 'deleteBlocks',
  signature: '{ op: "deleteBlocks", target }',
  keys: [],
  target: 'required',
  validate(op, where) {
    return validateShape(op, this, where)
  },
  apply: runDeleteBlocks,
})

register({
  name: 'moveBlocks',
  signature:
    '{ op: "moveBlocks", blockIndexes: [n(0-based)], afterBlockIndex: n(0-based, -1 = start) }  // move the blocks (relative order kept) after afterBlockIndex; -1 = start of document',
  keys: ['blockIndexes', 'afterBlockIndex'],
  target: 'none',
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    const indexes = op.blockIndexes
    if (
      !Array.isArray(indexes) ||
      indexes.length === 0 ||
      indexes.some((i) => !Number.isInteger(i) || Number(i) < 0)
    ) {
      return `${where}: blockIndexes must be a non-empty array of non-negative integers`
    }
    return validateAfterBlockIndex(op, where)
  },
  apply: runMoveBlocks,
})

register({
  name: 'setList',
  signature:
    '{ op: "setList", target, kind?: "bullet"|"number" }  // paragraphs to list items (default bullet); heading blocks are not converted',
  keys: ['kind'],
  target: 'required',
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if (op.kind !== undefined && op.kind !== 'bullet' && op.kind !== 'number') {
      return `${where}: kind must be "bullet" or "number"`
    }
    return null
  },
  apply: runSetList,
})

register({
  name: 'clearList',
  signature: '{ op: "clearList", target }  // list items back to body paragraphs',
  keys: [],
  target: 'required',
  validate(op, where) {
    return validateShape(op, this, where)
  },
  apply: runClearList,
})

register({
  name: 'setImageProperties',
  signature:
    '{ op: "setImageProperties", target, widthPx?, heightPx?: n(px >0), align?: "left"|"center"|"right"|null, rotation?: n(0-359 degrees), flipH?, flipV?, wrap?: "inline"|"square"|"tight"|"topAndBottom"|"behind"|"inFront", position?: "top|center|bottom-left|center|right" }  // pictures only (target nodeType "image": picture blocks and the pictures in a text block; align is for picture blocks); one dimension scales the other; rotation is clockwise degrees; position = a place in the margins with square wrap (e.g. "top-right")',
  keys: IMAGE_KEYS,
  target: 'required',
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    for (const k of ['widthPx', 'heightPx'] as const) {
      if (op[k] !== undefined && !isPositiveOrNull(op[k])) {
        return `${where}: ${k} must be a positive number (or null)`
      }
    }
    if (
      op.align !== undefined &&
      op.align !== null &&
      !['left', 'center', 'right'].includes(String(op.align))
    ) {
      return `${where}: align must be left / center / right (or null)`
    }
    if (
      op.rotation !== undefined &&
      !(Number.isInteger(op.rotation) && Number(op.rotation) >= 0 && Number(op.rotation) < 360)
    ) {
      return `${where}: rotation must be whole degrees from 0 to 359`
    }
    for (const k of ['flipH', 'flipV'] as const) {
      if (op[k] !== undefined && typeof op[k] !== 'boolean')
        return `${where}: ${k} must be a boolean`
    }
    if (op.wrap !== undefined && !Object.hasOwn(PICTURE_WRAPS, String(op.wrap))) {
      return `${where}: wrap must be one of ${Object.keys(PICTURE_WRAPS).join(', ')}`
    }
    if (op.position !== undefined) {
      const place = loadedPlace()
      const error = place
        ? place.placeError(op.position, where)
        : `${where}: its code has not loaded`
      if (error) return error
    }
    if (present(op, IMAGE_KEYS).length === 0) {
      return `${where}: give at least one of ${IMAGE_KEYS.join(', ')}`
    }
    return null
  },
  apply: runSetImageProperties,
})

register({
  name: 'insertToc',
  signature:
    '{ op: "insertToc", afterBlockIndex: n(0-based, -1 = start) }  // insert a TOC field after that block (-1 = start of document); entries come from the current headings, Word computes page numbers on open; fails if the document has no headings',
  keys: ['afterBlockIndex'],
  target: 'none',
  validate(op, where) {
    return validateShape(op, this, where) ?? validateAfterBlockIndex(op, where)
  },
  apply: runInsertToc,
})

// 3D pictures (docs/spec/docs-model3d.md, AI and outside agents)
for (const def of model3dOpDefs({
  validateShape,
  validateAfterBlockIndex,
  matchTarget,
  topLevelBlocks,
})) {
  register(def)
}

for (const def of tableOpDefs({
  validateShape,
  matchTarget,
  markChanged,
  normalizeHex,
  checkHex,
})) {
  register(def)
}

// fields, list levels and definitions, tab stops, row height: listed now, their code on use
// (docs/spec/docs-shared-agent.md, List numbering)
for (const def of moreOpDefs()) register(def)

// ---- UI-only ops (same executor, same target resolution, never offered to the model) ----

const validDelta = (op: Op, where: string): string | null =>
  op.delta === 1 || op.delta === -1 ? null : `${where}: delta must be 1 or -1`

register({
  name: 'setParagraphAttrs',
  signature: '{ op: "setParagraphAttrs", target, attrs: Record<string, unknown> }',
  keys: ['attrs'],
  target: 'required',
  hidden: true,
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if (!op.attrs || typeof op.attrs !== 'object' || Object.keys(op.attrs).length === 0) {
      return `${where}: attrs must be a non-empty object`
    }
    return null
  },
  apply: runSetParagraphAttrs,
})

register({
  name: 'setOutlineLevel',
  signature: '{ op: "setOutlineLevel", target, level: 0-9 }',
  keys: ['level'],
  target: 'required',
  hidden: true,
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if (!Number.isInteger(op.level) || Number(op.level) < 0 || Number(op.level) > 9) {
      return `${where}: level must be an integer between 0 and 9`
    }
    return null
  },
  apply: runSetOutlineLevel,
})

register({
  name: 'stepIndent',
  signature: '{ op: "stepIndent", target, delta: 1|-1 }',
  keys: ['delta'],
  target: 'required',
  hidden: true,
  validate(op, where) {
    return validateShape(op, this, where) ?? validDelta(op, where)
  },
  apply: runStepIndent,
})

register({
  name: 'stepHangingIndent',
  signature: '{ op: "stepHangingIndent", target, delta: 1|-1 }',
  keys: ['delta'],
  target: 'required',
  hidden: true,
  validate(op, where) {
    return validateShape(op, this, where) ?? validDelta(op, where)
  },
  apply: runStepHangingIndent,
})

for (const def of styleOpDefs({
  validateShape,
  matchTarget,
  changedAttrs,
  paragraphsIn,
  scopedRange,
})) {
  register(def)
}

/**
 * Validate every op, then apply the batch as one transaction. Any invalid op
 * rejects the whole batch (atomic) with every error listed, each followed by
 * the op's usage line; dryRun stops after planning.
 */
/**
 * How many top-level blocks the batch's deleteBlocks ops would remove from the current
 * document (docs/spec/ai.md, Confirming destructive actions). Read-only; an op it
 * cannot read counts nothing (executeOps reports it).
 */
export function deletedBlockCount(editor: Editor, given: unknown, paraIdOf?: ParaIdLookup): number {
  const ops = canonicalDocOps(given)
  if (!Array.isArray(ops)) return 0
  const { from, to } = editor.state.selection
  const deleted = new Set<number>()
  for (const raw of ops) {
    if (!raw || typeof raw !== 'object' || (raw as Op).op !== 'deleteBlocks') continue
    try {
      const op = withIdIndexes(atIndexes(raw as Op, editor.state.doc), editor.state.doc, paraIdOf)
      for (const block of matchTarget(editor.state.doc, targetOf(op), { from, to }))
        if (!isTrackedDeleted(block.node)) deleted.add(block.index)
    } catch {
      /* executeOps reports the op */
    }
  }
  return deleted.size
}

type Edit = { name: string; before: PmDocNode; steps: Step[] }

/** The recorder runs once, over the whole call; run on each op alone it tells which ones it covers. */
function reportUnrecorded(editor: Editor, edits: Edit[], reports: string[]): void {
  if (edits.length < 2 || !editor.storage.trackChanges?.enabled) return
  const plugins = editor.state.plugins.filter((plugin) => plugin.spec.appendTransaction)
  const missed = edits.filter(({ before, steps }) => {
    const state = EditorState.create({ doc: before, plugins })
    const tr = state.tr
    for (const step of steps) tr.step(step)
    return recordedChanges(state.applyTransaction(tr).state.doc) === recordedChanges(before)
  })
  if (missed.length) reports.push(`${missed.map(({ name }) => name).join(', ')}: ${UNTRACKED_NOTE}`)
}

export function executeOps(editor: Editor, given: unknown, ctx: OpContext = {}): ExecuteOutcome {
  const ops = canonicalDocOps(given)
  if (!Array.isArray(ops) || ops.length === 0) return failure('ops must be a non-empty array')
  const plan: string[] = []
  const errors: string[] = []
  const planned: Array<[Op, OpDef]> = []
  ops.forEach((raw, i) => {
    const where = `op #${i}`
    if (!raw || typeof raw !== 'object' || typeof (raw as Op).op !== 'string') {
      errors.push(`${where}: must be an object with an "op" name field`)
      return
    }
    const op = raw as Op
    const def = REGISTRY.get(op.op)
    if (!def || (!offered(def) && ctx.source !== 'ui')) {
      errors.push(`${where}: unknown op "${op.op}". Supported ops: [${opNames().join(', ')}]`)
      return
    }
    const error =
      def.validate(op, `${where} ${op.op}`) ??
      idTargetError(op, editor.state.doc, ctx.paraIdOf, where)
    if (error) {
      errors.push(`${error}\n  usage: ${def.signature}`)
      return
    }
    planned.push([op, def])
    plan.push(`#${i} ${op.op}${op.target ? ` ${JSON.stringify(op.target)}` : ''}`)
  })
  if (errors.length > 0) {
    return failure(
      `${errors.join('\n')}\nNothing was applied (atomic): fix the op(s) and resend the whole batch.`,
    )
  }
  if (ctx.dryRun) return { ok: true, results: [], summary: '', plan }

  const tr = editor.state.tr
  const schema = editor.schema
  const selection = frozenSelectionRange(editor, ctx.selection) ?? editor.state.selection
  const cells = ctx.selection ? ctx.selection.cells : editor.state.selection.ranges.length > 1
  const results: OpResult[] = []
  const reports: string[] = []
  const edits: Edit[] = []
  try {
    for (const [op, def] of planned) {
      // selection positions mapped through the steps applied so far
      const sel: SelRange = {
        from: tr.mapping.map(selection.from),
        to: tr.mapping.map(selection.to),
        cells,
      }
      const before = tr.doc
      const done = tr.steps.length
      const resolved = withIdIndexes(atIndexes(op, tr.doc), tr.doc, ctx.paraIdOf)
      const result = def.apply(resolved, { tr, schema, sel, ctx, editor })
      carryNumbers(tr, done)
      results.push(result)
      if (tr.steps.length > done)
        edits.push({ name: `op #${ops.indexOf(op)} ${op.op}`, before, steps: tr.steps.slice(done) })
      if (result.report && ctx.source !== 'ui')
        reports.push(
          `op #${ops.indexOf(op)} ${op.op}: ${typeof result.report === 'string' ? result.report : result.report()}`,
        )
      else if (op.target !== undefined && ctx.source !== 'ui') {
        const line = changedBlocksLine(before, tr.doc)
        if (line) reports.push(`op #${ops.indexOf(op)} ${op.op} changed blocks ${line}`)
      }
    }
  } catch (e) {
    return failure(e instanceof Error ? e.message : String(e))
  }

  if (tr.steps.length > 0) {
    // intent record for consumers downstream of the Step stream (journal, analytics)
    tr.setMeta('docsOps', { source: ctx.source ?? 'ai', ops: planned.map(([op]) => op.op) })
    // route through the TrackChanges recorder so AI format/text edits become
    // reviewable revisions under the AI author (same pipeline as manual edits)
    const storage = editor.storage.trackChanges as { enabled: boolean; author: string } | undefined
    if (ctx.track && storage) {
      const prev = { enabled: storage.enabled, author: storage.author }
      storage.enabled = true
      storage.author = ctx.track.author
      try {
        reportUnrecorded(editor, edits, reports)
        editor.view.dispatch(tr)
      } finally {
        storage.enabled = prev.enabled
        storage.author = prev.author
      }
    } else {
      if (ctx.source !== 'ui') reportUnrecorded(editor, edits, reports)
      editor.view.dispatch(tr)
    }
  }
  const summary = summarize(results)
  return {
    ok: true,
    results,
    summary,
    receipt: receipt(results, summary, tr.before, tr.doc),
    plan,
    ...(reports.length > 0 ? { blockReport: reports.join('\n') } : {}),
  }
}

/**
 * The app's own UI (ribbon, shortcuts, dialogs) issues ops through here: no AI
 * highlight, UI-only ops allowed, focus restored like a tiptap chain would.
 * Returns true when something changed. A validation failure is a programming
 * error in the caller, so it is logged rather than surfaced.
 */
export function runUiOps(editor: Editor, ops: Op[], opts: { focus?: boolean } = {}): boolean {
  const outcome = executeOps(editor, ops, { source: 'ui' })
  if (!outcome.ok) {
    console.error('runUiOps rejected', outcome.error)
    return false
  }
  if (opts.focus !== false) editor.commands.focus()
  return outcome.results.some((r) => r.changed > 0)
}
