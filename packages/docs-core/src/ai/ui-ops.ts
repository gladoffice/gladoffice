// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Node as PmDocNode } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import type { Step } from '@tiptap/pm/transform'
import { recordedChanges, UNTRACKED_NOTE } from './held-marks'
import { lockRefusal } from '../editor/control-locks'
import { withTrackRecorder } from '../editor/revisions'
import { frozenSelectionRange, summarize, receipt, changedBlocksLine, failure } from './ops/report'
import { atIndexes, carryNumbers } from './block-numbers'
import { idTargetError, withBlockIndexes } from './block-ids'
import type { ExecuteOutcome, Op, OpContext, OpDef, OpResult, SelRange } from './ops'
import { validateShape } from './ops/shape'
import {
  runSetParagraphAttrs,
  runSetOutlineLevel,
  runStepIndent,
  runStepHangingIndent,
} from './ops/paragraph-runners'

export const uiOps = new Map<string, OpDef>()
function register(def: OpDef): void {
  uiOps.set(def.name, def)
}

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

export function executeBatch(
  editor: Editor,
  ops: unknown,
  ctx: OpContext,
  registry: ReadonlyMap<string, OpDef>,
): ExecuteOutcome {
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
    const def = registry.get(op.op)
    if (!def) {
      errors.push(
        `${where}: unknown op "${op.op}". Supported ops: [${[...registry.keys()].join(', ')}]`,
      )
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
  const styles = editor.storage.listNumbering?.styles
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
      const resolved = withBlockIndexes(atIndexes(op, tr.doc), tr.doc, ctx.paraIdOf, styles)
      const result = def.apply(resolved, { tr, schema, sel, ctx, editor })
      carryNumbers(tr, done)
      results.push(result)
      const steps = tr.steps.slice(done)
      const name = `op #${ops.indexOf(op)} ${op.op}`
      const edit = { before, doc: tr.doc, steps, mapping: tr.mapping.slice(done) }
      const refusal = ctx.source !== 'ui' && op.op !== 'updateFields' && lockRefusal(edit)
      if (refusal) return failure(`${name}: ${refusal.reason}`)
      if (steps.length) edits.push({ name, before, steps })
      if (result.report && ctx.source !== 'ui')
        reports.push(
          `op #${ops.indexOf(op)} ${op.op}: ${typeof result.report === 'string' ? result.report : result.report()}`,
        )
      else if (op.target !== undefined && ctx.source !== 'ui') {
        const line = changedBlocksLine(before, tr.doc, styles)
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
    withTrackRecorder(editor, ctx.track, () => {
      if (ctx.track || ctx.source !== 'ui') reportUnrecorded(editor, edits, reports)
      editor.view.dispatch(tr)
    })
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
  const outcome = executeBatch(editor, ops, { source: 'ui' }, uiOps)
  if (!outcome.ok) {
    console.error('runUiOps rejected', outcome.error)
    return false
  }
  if (opts.focus !== false) editor.commands.focus()
  return outcome.results.some((r) => r.changed > 0)
}
