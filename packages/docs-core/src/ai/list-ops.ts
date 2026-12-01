// SPDX-License-Identifier: Apache-2.0
import {
  customLevelFromNumberingLevel,
  type CustomNumberingLevel,
  type NumberingDef,
} from '@gladoffice/docx-engine'
import type { Op, OpDef, OpResult, RunEnv } from './ops'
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
import {
  LIST_NUM_FMTS,
  fallbackLevel,
  nextNumId,
  pendingNumberingDefs,
  previousListNumId,
  rewriteNumIdForward,
  withLevelEdit,
  type PendingNumbering,
} from '../editor/pending-numbering'

/**
 * List levels and list definitions for apply_ops (docs/spec/docs-shared-agent.md, List
 * numbering): Change List Level, Define New Multilevel List / Number Format, Adjust List
 * Indents and Set Numbering Value. Levels are 0-based, as `docs read` shows them.
 */

/** The pending numbering of the open document, as the agent reaches it (AiDocExtras.lists) */
export interface AiListAccess {
  /** the definition a numId numbers with now: the file's or one made since it opened */
  def(numId: string): NumberingDef | undefined
  /** a new list definition from these levels; its numId */
  create(levels: CustomNumberingLevel[]): string
  /** a new list over the same definition whose level `ilvl` starts at `value`; null for an unknown numId */
  restart(numId: string, ilvl: number, value: number): string | null
  /** one level of the definition behind numId rewritten: every list sharing it changes */
  editLevel(numId: string, ilvl: number, patch: Partial<CustomNumberingLevel>): boolean
}

/** Where a pending numbering state lives: the controller's store (or its draft), the CLI's copy */
export interface PendingNumberingPort {
  parsed(): ReadonlyMap<string, NumberingDef> | undefined
  get(): PendingNumbering
  set(next: PendingNumbering): void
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
          { numId: id, abstractNumId: source.abstractNumId, startOverrides: { [ilvl]: value } },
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
  }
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

/** the first top-level list item the target matches */
function firstListItem(op: Op, env: RunEnv): TopBlock & { numId: string; ilvl: number } {
  const hit = matchTarget(env.tr.doc, targetOf(op), env.sel).find(
    (b) => b.node.type.name === 'docListItem',
  )
  if (!hit) throw new Error(`${op.op}: the target holds no list item`)
  const numId = hit.node.attrs.numId as string | null
  if (numId == null || !env.ctx.lists?.def(String(numId)))
    throw new Error(`${op.op}: the list at block ${hit.index} has no numbering definition`)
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

function runDefineList(op: Op, env: RunEnv): OpResult {
  const { tr, schema, ctx, sel } = env
  if (!ctx.lists) throw unavailable(op)
  const matched = matchTarget(tr.doc, targetOf(op), sel)
  const protectedCount = matched.filter((b) => b.node.type.name === 'docProtected').length
  // headings keep their role, as setList leaves them
  const blocks = matched.filter((b) => ['docParagraph', 'docListItem'].includes(b.node.type.name))
  if (blocks.length === 0) return result(op, matched.length, 0, protectedCount)
  const levels = definedLevels(op.levels as Array<Record<string, unknown>>)
  const numId = ctx.lists.create(levels)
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
  if (!env.ctx.lists) throw unavailable(op)
  const item = firstListItem(op, env)
  const ilvl = op.level === undefined ? item.ilvl : Number(op.level)
  env.ctx.lists.editLevel(item.numId, ilvl, levelPatch(op))
  markChanged(env.tr, item.pos, env.ctx)
  return result(op, 1, 1)
}

function runSetNumberingValue(op: Op, env: RunEnv): OpResult {
  const { tr, ctx } = env
  const lists = ctx.lists
  if (!lists) throw unavailable(op)
  const item = firstListItem(op, env)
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

const LEVEL_SIGNATURE =
  'format?: "decimal"|"upperRoman"|"lowerLetter"|"bullet"|… (a number style of the define dialogs), text?: "%1." (level text; %1…%9 = level counters; a bullet\'s symbol), start?: n(≥0), indentLeft?, hanging?: twips|"0.5in"'

export const LIST_OP_DEFS: OpDef[] = [
  {
    name: 'setListLevel',
    signature:
      '{ op: "setListLevel", target, level: n(0-8; 0 = top level, as docs read shows) }  // Change List Level: list items of the target move to that level; other blocks are left alone',
    keys: ['level'],
    target: 'required',
    validate(op, where) {
      const shape = validateShape(op, this, where)
      if (shape) return shape
      return isLevelIndex(op.level) ? null : `${where}: level must be an integer from 0 to 8`
    },
    apply: runSetListLevel,
  },
  {
    name: 'defineList',
    signature: `{ op: "defineList", target, levels: [{ ${LEVEL_SIGNATURE} }] (1-9, level 0 first) }  // Define New Multilevel List / Number Format: a new list definition; the target paragraphs become its items (list items keep their level, paragraphs start at 0, headings are skipped); levels not given continue the last one's format one indent step deeper`,
    keys: ['levels'],
    target: 'required',
    validate(op, where) {
      const shape = validateShape(op, this, where)
      if (shape) return shape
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
  {
    name: 'editListLevel',
    signature: `{ op: "editListLevel", target, level?: n(0-8), ${LEVEL_SIGNATURE} }  // Adjust List Indents / Define on an existing list: rewrites one level (default: the first targeted item's) of the first targeted list item's definition; every list sharing that definition changes, as in Word`,
    keys: ['level', ...LEVEL_KEYS],
    target: 'required',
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
  {
    name: 'setNumberingValue',
    signature:
      '{ op: "setNumberingValue", target, mode: "restart"|"continue", value?: n(≥0) }  // at the first targeted list item: restart = a new list from there starting at value (default 1); continue = join the list before it, a value then skips the count to it; later items of the same list follow',
    keys: ['mode', 'value'],
    target: 'required',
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
]
