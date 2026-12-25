// SPDX-License-Identifier: Apache-2.0
import type { TabStop } from '@gladoffice/docx-engine'
import type { Op, OpResult, RunEnv } from './ops'
import type { MoreOpRun } from './more-op-catalog'
import { blockNumber } from './block-numbers'
import { validateShape } from './ops/validate'
import { changedAttrs, matchTarget, paragraphsIn, scopedRange, targetOf } from './ops/targets'
import { parseTwips } from './lengths'
import { directTabStops } from '../editor/tab-stop-list'

/**
 * Tab stops for apply_ops (docs/spec/docs-shared-agent.md, Editor commands as tools): the
 * Tabs dialog's Set, Clear and Clear All on the paragraph `tabStops` attr the ruler writes.
 * Loaded on use, like the list ops.
 */

/**
 * A paragraph's tab stops as its `tabStops` attr holds them (JSON): direct stops, `clear`
 * entries and display-only stops (`inherited` from the style chain, `rel` from a w:ptab).
 * Anything unreadable is no stop at all, so a broken attr cannot make unbounded geometry.
 */
function tabStopsOf(attr: unknown): TabStop[] {
  if (typeof attr !== 'string') return []
  try {
    const parsed: unknown = JSON.parse(attr)
    return Array.isArray(parsed)
      ? parsed.filter(
          (stop): stop is TabStop =>
            !!stop && typeof stop === 'object' && Number.isFinite((stop as TabStop).pos),
        )
      : []
  } catch {
    return []
  }
}

const ALIGNMENTS = ['left', 'center', 'right', 'decimal', 'bar'] as const
const LEADERS = ['none', 'dot', 'hyphen', 'underscore', 'heavy', 'middleDot'] as const
/** half a point: a position this close to a stop is that stop */
const SAME_STOP_TWIPS = 10
const MAX_TAB_TWIPS = 31_680

interface StopInput {
  position: unknown
  alignment?: TabStop['val']
  leader?: (typeof LEADERS)[number]
}

const positionOf = (value: unknown): number | null => {
  const twips = parseTwips(value)
  return twips === undefined || twips < 0 || twips > MAX_TAB_TWIPS ? null : twips
}

const near = (stop: TabStop, pos: number) =>
  stop.val !== 'clear' && Math.abs(stop.pos - pos) <= SAME_STOP_TWIPS

const describe = (stops: TabStop[]): string =>
  stops
    .filter((s) => s.val !== 'clear' && !s.rel)
    .map(
      (s) =>
        `${s.pos} twips ${s.val}${s.leader && s.leader !== 'none' ? ` ${s.leader} leader` : ''}`,
    )
    .join(', ') || 'none'

function validate(op: Op, where: string): string | null {
  if (op.set === undefined && op.remove === undefined && op.clearAll === undefined)
    return `${where}: give at least one of set, remove, clearAll`
  if (op.clearAll !== undefined && op.clearAll !== true) return `${where}: clearAll must be true`
  if (op.remove !== undefined) {
    if (!Array.isArray(op.remove) || op.remove.length === 0)
      return `${where}: remove must be a non-empty array of positions`
    if (op.remove.some((p) => positionOf(p) === null))
      return `${where}: remove positions must be twips or lengths like "3cm" (0 to 22in)`
  }
  if (op.set !== undefined) {
    if (!Array.isArray(op.set) || op.set.length === 0)
      return `${where}: set must be a non-empty array of { position, alignment?, leader? }`
    for (const [i, raw] of op.set.entries()) {
      const at = `${where} set[${i}]`
      if (!raw || typeof raw !== 'object') return `${at}: must be an object`
      const stop = raw as Record<string, unknown>
      const unknown = Object.keys(stop).filter(
        (k) => !['position', 'alignment', 'leader'].includes(k),
      )
      if (unknown.length)
        return `${at}: unknown field(s) ${unknown.join(', ')}; allowed: position, alignment, leader`
      if (positionOf(stop.position) === null)
        return `${at}: position must be twips or a length like "3cm" (0 to 22in)`
      if (stop.alignment !== undefined && !ALIGNMENTS.includes(stop.alignment as never))
        return `${at}: alignment must be one of ${ALIGNMENTS.join(', ')}`
      if (stop.leader !== undefined && !LEADERS.includes(stop.leader as never))
        return `${at}: leader must be one of ${LEADERS.join(', ')}`
    }
  }
  return null
}

function runSetTabStops(op: Op, env: RunEnv): OpResult {
  const { tr, ctx, sel } = env
  const target = targetOf(op)
  const matched = matchTarget(tr.doc, target, sel)
  let changed = 0
  let skippedProtected = 0
  for (const b of matched) {
    if (b.node.type.name === 'docProtected') {
      skippedProtected++
      continue
    }
    for (const p of paragraphsIn(b, scopedRange(target, sel))) {
      const all = tabStopsOf(p.node.attrs.tabStops)
      const original = all.filter((s) => !s.rel)
      const relative = all.filter((s) => s.rel)
      let edited = op.clearAll ? [] : original
      for (const raw of (op.remove as unknown[] | undefined) ?? []) {
        const pos = positionOf(raw)!
        if (!edited.some((s) => near(s, pos)))
          throw new Error(
            `${op.op}: no tab stop at ${pos} twips in block ${blockNumber(tr.doc, b.index)}; its stops: ${describe(edited)}`,
          )
        edited = edited.filter((s) => !near(s, pos))
      }
      for (const input of (op.set as StopInput[] | undefined) ?? []) {
        const pos = positionOf(input.position)!
        const old = edited.find((s) => near(s, pos))
        const leader = input.leader ?? old?.leader
        const stop: TabStop = {
          pos: old?.pos ?? pos,
          val: input.alignment ?? old?.val ?? 'left',
          ...(leader && leader !== 'none' ? { leader } : {}),
        }
        edited = [
          ...edited.filter((s) => s !== old && !(s.val === 'clear' && s.pos === stop.pos)),
          stop,
        ]
      }
      edited.sort((a, z) => a.pos - z.pos)
      const direct = directTabStops(original, edited)
      const next =
        direct.length || relative.length ? JSON.stringify([...direct, ...relative]) : null
      if (next === (p.node.attrs.tabStops ?? null)) continue
      tr.setNodeMarkup(p.pos, undefined, changedAttrs(ctx, { ...p.node.attrs, tabStops: next }))
      changed++
    }
  }
  return { op: op.op, matched: matched.length, changed, skippedProtected }
}

/** checks and changes of setTabStops (its catalog entry: more-op-catalog.ts) */
export const TAB_OP_RUNS: Record<string, MoreOpRun> = {
  setTabStops: {
    validate(op, where) {
      return validateShape(op, this, where) ?? validate(op, where)
    },
    apply: runSetTabStops,
  },
}
