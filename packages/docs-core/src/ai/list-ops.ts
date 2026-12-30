// SPDX-License-Identifier: Apache-2.0
import {
  customLevelFromNumberingLevel,
  type CustomNumberingLevel,
  type NumberingDef,
} from '@gladoffice/docx-engine'
import { blockNumber } from './block-numbers'
import type { Op, OpResult, RunEnv } from './ops'
import type { Editor } from '@tiptap/core'
import { settleListNumbers } from '../editor/list-starts'
import type { MoreOpRun } from './more-op-catalog'
import { headingLevelIn } from './heading-style'
import { validateShape } from './ops/validate'
import {
  changedAttrs,
  markChanged,
  matchTarget,
  paragraphsIn,
  scopedRange,
  targetOf,
  type TopBlock,
} from './ops/targets'
import { parseTwips } from './lengths'
import { LIST_NUM_FMTS } from '../editor/list-formats'
import {
  nextNumId,
  previousListNumId,
  rewriteNumIdForward,
  type PendingNumberingPort,
} from '../editor/pending-numbering'
import { fallbackLevel, pendingNumberingDefs, withLevelEdit } from '../editor/numbering-overlay'

/**
 * List levels and list definitions for apply_ops (docs/spec/docs-shared-agent.md, List
 * numbering): Change List Level, Define New Multilevel List / Number Format, Adjust List
 * Indents and Set Numbering Value. Levels are 0-based, as `docs read` shows them. Their
 * names and signatures are in the catalog from first open (more-op-catalog.ts); this code
 * loads on use.
 */

/** The pending numbering of the open document, as the list ops use it */
interface AiListAccess {
  /** the definition a numId numbers with now: the file's or one made since it opened */
  def(numId: string): NumberingDef | undefined
  /** a new list definition from these levels; its numId */
  create(levels: CustomNumberingLevel[]): string
  /** a new list over the same definition whose level `ilvl` starts at `value`; null for an unknown numId */
  restart(numId: string, ilvl: number, value: number): string | null
  /** one level of the definition behind numId rewritten: every list sharing it changes */
  editLevel(numId: string, ilvl: number, patch: Partial<CustomNumberingLevel>): boolean
  /** the list a level of which is linked to this paragraph style (w:lvl/w:pStyle) */
  linkedTo(styleId: string): string | undefined
}

export function pendingListAccess(port: PendingNumberingPort): AiListAccess {
  const floor = { current: 0 }
  const parsed = () => port.parsed() ?? new Map<string, NumberingDef>()
  const def = (numId: string) => pendingNumberingDefs(parsed(), port.get()).get(numId)
  const fresh = () => nextNumId(parsed().keys(), port.get(), floor)
  return {
    def,
    create(levels) {
      const numId = fresh()
      const kind = levels[0]?.numFmt === 'bullet' ? ('bullet' as const) : ('ordered' as const)
      const p = port.get()
      port.set({ ...p, newDefs: [...p.newDefs, { numId, kind, levels }] })
      return numId
    },
    restart(numId, ilvl, value) {
      const source = def(numId)
      if (!source) return null
      const id = fresh()
      const p = port.get()
      port.set({
        ...p,
        restartNums: [
          ...p.restartNums,
          {
            numId: id,
            abstractNumId: source.abstractNumId,
            overrideNumId: source.levelOverrides?.numId,
            startOverrides: { [ilvl]: value },
          },
        ],
      })
      return id
    },
    editLevel(numId, ilvl, patch) {
      const source = def(numId)
      if (!source) return false
      const base = source.levels[ilvl]
        ? customLevelFromNumberingLevel(source.levels[ilvl])
        : fallbackLevel(ilvl)
      port.set(withLevelEdit(port.get(), source, ilvl, { ...base, ...patch }))
      return true
    },
    linkedTo(styleId) {
      for (const [numId, d] of pendingNumberingDefs(parsed(), port.get()))
        if (Object.values(d.levels).some((l) => l?.pStyle === styleId)) return numId
      return undefined
    },
  }
}

/** The numbers of a new HTML list, for a host without the app's fill (installListNumIdFill) */
export function settlePendingNumbers(editor: Editor, port: PendingNumberingPort): void {
  const defs = () => pendingNumberingDefs(port.parsed() ?? new Map(), port.get())
  const { tr } = editor.state
  const { restart } = pendingListAccess(port)
  settleListNumbers(tr, defs, ({ numId }, ilvl, value) => restart(numId, ilvl, value)!)
  if (tr.docChanged) editor.view.dispatch(tr)
}

const FORMATS: readonly string[] = ['bullet', ...LIST_NUM_FMTS]
const LEVEL_KEYS = ['format', 'text', 'start', 'indentLeft', 'hanging'] as const
const MAX_INDENT_TWIPS = 31_680
const MAX_START = 32_767

const isLevelIndex = (v: unknown) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 8

/** the level fields of `spec` (an op or one entry of defineList.levels), or an error */
function checkLevel(spec: Record<string, unknown>, where: string): string | null {
  if (spec.format !== undefined && !FORMATS.includes(String(spec.format)))
    return `${where}: format must be one of ${FORMATS.join(', ')}`
  if (spec.text !== undefined && (typeof spec.text !== 'string' || spec.text.length > 64))
    return `${where}: text must be a string of at most 64 characters (%1…%9 are the level counters)`
  if (
    spec.start !== undefined &&
    !(Number.isInteger(spec.start) && Number(spec.start) >= 0 && Number(spec.start) <= MAX_START)
  )
    return `${where}: start must be an integer from 0 to ${MAX_START}`
  for (const key of ['indentLeft', 'hanging'] as const) {
    if (spec[key] === undefined) continue
    const twips = parseTwips(spec[key])
    const min = key === 'hanging' ? 0 : -MAX_INDENT_TWIPS
    if (twips === undefined || twips < min || twips > MAX_INDENT_TWIPS)
      return `${where}: ${key} must be twips or a length like "0.5in" (${key === 'hanging' ? '0 or more' : 'may be negative'})`
  }
  return null
}

/** the CustomNumberingLevel fields an op or level spec gives */
function levelPatch(spec: Record<string, unknown>): Partial<CustomNumberingLevel> {
  const patch: Partial<CustomNumberingLevel> = {}
  if (spec.format !== undefined) patch.numFmt = String(spec.format)
  if (spec.text !== undefined) patch.lvlText = String(spec.text)
  if (spec.start !== undefined) patch.start = Number(spec.start)
  if (spec.indentLeft !== undefined) patch.indentLeft = parseTwips(spec.indentLeft)!
  if (spec.hanging !== undefined) patch.hanging = parseTwips(spec.hanging)!
  return patch
}

/**
 * The nine levels of a defined list: the given ones, then the last given one's format one
 * indent step deeper per level, its counter moved to each level (`(%2)` → `(%3)`).
 */
function definedLevels(specs: Array<Record<string, unknown>>): CustomNumberingLevel[] {
  const out: CustomNumberingLevel[] = []
  const lastIndex = specs.length - 1
  for (let i = 0; i < 9; i++) {
    const spec = specs[Math.min(i, lastIndex)]
    const patch = levelPatch(spec)
    const format = patch.numFmt ?? 'decimal'
    const bullet = format === 'bullet'
    const ownText = patch.lvlText ?? (bullet ? '•' : `%${Math.min(i, lastIndex) + 1}.`)
    const text =
      i <= lastIndex || bullet ? ownText : ownText.split(`%${lastIndex + 1}`).join(`%${i + 1}`)
    out.push({
      numFmt: format,
      lvlText: text,
      indentLeft:
        i <= lastIndex && patch.indentLeft !== undefined ? patch.indentLeft : 720 * (i + 1),
      hanging: patch.hanging ?? 360,
      ...(patch.start !== undefined && patch.start !== 1 ? { start: patch.start } : {}),
    })
  }
  return out
}

const unavailable = (op: Op): Error =>
  new Error(`${op.op}: list definitions are not available here`)

/** the pending numbering the op writes; an op that needs one fails without it */
function listsOf(op: Op, env: RunEnv): AiListAccess {
  if (!env.ctx.lists) throw unavailable(op)
  return pendingListAccess(env.ctx.lists)
}

/** the first top-level list item the target matches */
function firstListItem(
  op: Op,
  env: RunEnv,
  lists: AiListAccess,
): TopBlock & { numId: string; ilvl: number } {
  const hit = matchTarget(env.tr.doc, targetOf(op), env.sel).find(
    (b) => b.node.type.name === 'docListItem',
  )
  if (!hit) throw new Error(`${op.op}: the target holds no list item`)
  const numId = hit.node.attrs.numId as string | null
  if (numId == null || !lists.def(String(numId)))
    throw new Error(
      `${op.op}: the list at block ${blockNumber(env.tr.doc, hit.index)} has no numbering definition`,
    )
  return { ...hit, numId: String(numId), ilvl: Number(hit.node.attrs.ilvl) || 0 }
}

const result = (op: Op, matched: number, changed: number, skippedProtected = 0): OpResult => ({
  op: op.op,
  matched,
  changed,
  skippedProtected,
})

function runSetListLevel(op: Op, env: RunEnv): OpResult {
  const { tr, ctx, sel } = env
  const target = targetOf(op)
  const matched = matchTarget(tr.doc, target, sel)
  const level = Number(op.level)
  let changed = 0
  for (const b of matched)
    for (const p of paragraphsIn(b, scopedRange(target, sel))) {
      if (p.node.type.name !== 'docListItem' || Number(p.node.attrs.ilvl) === level) continue
      tr.setNodeMarkup(p.pos, undefined, changedAttrs(ctx, { ...p.node.attrs, ilvl: level }))
      changed++
    }
  return result(op, matched.length, changed)
}

/**
 * Heading numbering as Word's "Link level to style": level n is linked to the style of heading
 * level n + 1, and that style takes the list, so every heading in it is numbered.
 */
function runHeadingNumbering(op: Op, env: RunEnv): OpResult {
  const lists = listsOf(op, env)
  const styles = env.ctx.styles
  if (!styles) throw new Error(`${op.op}: styles are not available here`)
  const specs = op.levels as Array<Record<string, unknown>>
  const known = styles.list()
  const styleOf = (level: number) =>
    known.find((s) => s.type === 'paragraph' && s.headingLevel === level)?.styleId
  const ids = specs.map((_, i) => styleOf(i + 1) ?? `Heading${i + 1}`)
  const levels = definedLevels(specs).map((l, i) => (ids[i] ? { ...l, pStyle: ids[i] } : l))
  // one list per set of heading styles: numbering that is already there (a Word file's, or an
  // earlier defineList's) is rewritten, not doubled; on all nine levels, as Word links a
  // heading list to Heading 1-9, and a level not given keeps its own linked style
  const existing = lists.linkedTo(ids[0]!)
  if (existing) levels.forEach((level, ilvl) => lists.editLevel(existing, ilvl, level))
  const numId = existing ?? lists.create(levels)
  for (const [ilvl, styleId] of ids.entries()) {
    const error = styles.upsert({
      styleId,
      // a missing heading style is created as Word's built-in one
      ...(styleOf(ilvl + 1)
        ? {}
        : { type: 'paragraph' as const, name: `heading ${ilvl + 1}`, builtIn: true }),
      pPr: { numPr: { numId, ilvl }, outlineLevel: ilvl + 1 },
    })
    if (error) throw new Error(`${op.op}: ${error}`)
  }
  return result(op, ids.length, ids.length)
}

function runDefineList(op: Op, env: RunEnv): OpResult {
  if (op.headings === true) return runHeadingNumbering(op, env)
  const { tr, schema, ctx, sel } = env
  const lists = listsOf(op, env)
  const matched = matchTarget(tr.doc, targetOf(op), sel)
  const protectedCount = matched.filter((b) => b.node.type.name === 'docProtected').length
  // headings keep their role, as setList leaves them
  const blocks = matched.filter(
    (b) =>
      ['docParagraph', 'docListItem'].includes(b.node.type.name) &&
      !headingLevelIn(env.editor, b.node),
  )
  if (blocks.length === 0) return result(op, matched.length, 0, protectedCount)
  const levels = definedLevels(op.levels as Array<Record<string, unknown>>)
  const numId = lists.create(levels)
  const kind = levels[0].numFmt === 'bullet' ? 'bullet' : 'ordered'
  for (const b of blocks) {
    const item = b.node.type.name === 'docListItem'
    tr.setNodeMarkup(
      b.pos,
      schema.nodes.docListItem,
      changedAttrs(ctx, {
        ...b.node.attrs,
        ...(item ? {} : { styleId: null, ilvl: 0 }),
        kind,
        numId,
      }),
    )
  }
  return result(op, matched.length, blocks.length, protectedCount)
}

function runEditListLevel(op: Op, env: RunEnv): OpResult {
  const lists = listsOf(op, env)
  const item = firstListItem(op, env, lists)
  const ilvl = op.level === undefined ? item.ilvl : Number(op.level)
  lists.editLevel(item.numId, ilvl, levelPatch(op))
  markChanged(env.tr, item.pos, env.ctx)
  return result(op, 1, 1)
}

function runSetNumberingValue(op: Op, env: RunEnv): OpResult {
  const { tr, ctx } = env
  const lists = listsOf(op, env)
  const item = firstListItem(op, env, lists)
  let source = item.numId
  if (op.mode === 'continue') {
    const previous = previousListNumId(tr.doc, item.index, item.numId)
    if (!previous) throw new Error(`${op.op}: there is no earlier list to continue`)
    rewriteNumIdForward(tr, item.index, item.numId, previous)
    source = previous
  }
  if (op.mode === 'restart' || op.value !== undefined) {
    const numId = lists.restart(source, item.ilvl, op.value === undefined ? 1 : Number(op.value))
    if (!numId) throw new Error(`${op.op}: the list has no numbering definition`)
    rewriteNumIdForward(tr, item.index, source, numId)
  }
  markChanged(tr, item.pos, ctx)
  return result(op, 1, 1)
}

/** checks and changes of the list ops, by name (their catalog entries: more-op-catalog.ts) */
export const LIST_OP_RUNS: Record<string, MoreOpRun> = {
  setListLevel: {
    validate(op, where) {
      const shape = validateShape(op, this, where)
      if (shape) return shape
      return isLevelIndex(op.level) ? null : `${where}: level must be an integer from 0 to 8`
    },
    apply: runSetListLevel,
  },
  defineList: {
    validate(op, where) {
      const shape = validateShape(op, this, where)
      if (shape) return shape
      if (op.headings !== undefined && op.headings !== true)
        return `${where}: headings must be true (numbers the heading styles) or left out`
      if (op.headings && op.target !== undefined)
        return `${where}: headings numbers every heading through its style and takes no target`
      if (!op.headings && op.target === undefined)
        return `${where}: give a target, or headings: true to number the headings`
      const levels = op.levels
      if (!Array.isArray(levels) || levels.length === 0 || levels.length > 9)
        return `${where}: levels must be an array of 1 to 9 level objects`
      for (const [i, level] of levels.entries()) {
        const at = `${where} levels[${i}]`
        if (!level || typeof level !== 'object' || Array.isArray(level))
          return `${at}: must be an object`
        const unknown = Object.keys(level).filter(
          (k) => !(LEVEL_KEYS as readonly string[]).includes(k),
        )
        if (unknown.length)
          return `${at}: unknown field(s) ${unknown.join(', ')}; allowed: ${LEVEL_KEYS.join(', ')}`
        if ((level as Record<string, unknown>).format === undefined)
          return `${at}: format is required`
        const error = checkLevel(level as Record<string, unknown>, at)
        if (error) return error
      }
      return null
    },
    apply: runDefineList,
  },
  editListLevel: {
    validate(op, where) {
      const shape = validateShape(op, this, where)
      if (shape) return shape
      if (op.level !== undefined && !isLevelIndex(op.level))
        return `${where}: level must be an integer from 0 to 8`
      if (LEVEL_KEYS.every((k) => op[k] === undefined))
        return `${where}: give at least one of ${LEVEL_KEYS.join(', ')}`
      return checkLevel(op, where)
    },
    apply: runEditListLevel,
  },
  setNumberingValue: {
    validate(op, where) {
      const shape = validateShape(op, this, where)
      if (shape) return shape
      if (op.mode !== 'restart' && op.mode !== 'continue')
        return `${where}: mode must be "restart" or "continue"`
      if (
        op.value !== undefined &&
        !(Number.isInteger(op.value) && Number(op.value) >= 0 && Number(op.value) <= MAX_START)
      )
        return `${where}: value must be an integer from 0 to ${MAX_START}`
      return null
    },
    apply: runSetNumberingValue,
  },
}
