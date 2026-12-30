// SPDX-License-Identifier: Apache-2.0
// findReplace's checks and changes (docs/spec/docs-shared-agent.md): loaded on use with the other
// more-ops (more-op-catalog.ts, where its signature stays from first open: the agent's most used op).
import type { Editor } from '@tiptap/core'
import type { FindHits } from '@gladoffice/docx-engine'
import type { Node as PmDocNode, Schema } from '@tiptap/pm/model'
import type { FindPlace, Op, OpResult, RunEnv } from './ops'
import type { MoreOpRun } from './more-op-catalog'
import type { ToolExecution } from './tools'
import { t } from '../i18n/locale'
import { isTrackedDeleted } from './doc-utils'
import {
  compileFind,
  expandReplacement,
  findInTextblock,
  type FindMode,
  type FindOptions,
} from '../editor/find'
import type { Transaction } from '@tiptap/pm/state'
import { replaceText } from '../editor/caret-marks'
import { locksAllow } from '../editor/control-locks'
import { placesLeft } from './find-places'
import { validateShape } from './ops/validate'
import {
  topLevelBlocks,
  blockText,
  matchTarget,
  refuseCells,
  scopedRange,
  paragraphsIn,
  insideClip,
  targetOf,
  markChanged,
} from './ops/targets'
import { textMatches } from './ops/runners'

const FIND_MODES: readonly FindMode[] = ['literal', 'wildcard', 'regex']

/** findReplace runs the Find panel's engine once it names a mode or wholeWord; else plain text */
const usesFindEngine = (op: Op): boolean => op.mode !== undefined || op.wholeWord !== undefined

const findOptions = (op: Op): FindOptions => ({
  matchCase: op.matchCase !== false,
  wholeWord: op.wholeWord === true,
  mode: (op.mode ?? 'literal') as FindMode,
  // the panel's own
  ...(op.matchWidth === true && { matchWidth: true }),
})

function validateFindPattern(op: Op, where: string): string | null {
  if (!usesFindEngine(op)) return null
  if (op.mode !== undefined && !FIND_MODES.includes(op.mode as FindMode))
    return `${where}: mode must be literal, wildcard or regex`
  const options = findOptions(op)
  const compiled = compileFind(String(op.find), options)
  if (!compiled.ok)
    return `${where}: find is not a valid ${options.mode} pattern (${compiled.error})`
  const probe = { from: 0, to: 0, text: '', groups: null, blockText: '', offset: 0 }
  if (expandReplacement(String(op.replace), probe, options.mode!).length > 1)
    return `${where}: replace cannot hold ^p (a paragraph mark): findReplace edits within one paragraph`
  return null
}

/** what the op replaces in a line outside the body; nothing if the new text splits the line (^p) */
export function opHits(op: Op, schema: Schema): FindHits {
  const find = String(op.find)
  const replace = String(op.replace)
  const options = findOptions(op)
  const compiled = usesFindEngine(op) ? compileFind(find, options) : null
  return (line) => {
    if (!line) return []
    const paragraph = schema.nodes.docParagraph!.create(null, schema.text(line))
    if (!compiled?.ok)
      return textMatches(paragraph, find, options.matchCase, false).map(
        ({ offset: from, end: to }) => ({ from, to, text: replace }),
      )
    return findInTextblock(paragraph, 0, compiled.query, options).flatMap((match) => {
      const [text, ...rest] = expandReplacement(replace, match, options.mode!)
      const { offset: from } = match
      return rest.length ? [] : [{ from, to: from + match.text.length, text: text! }]
    })
  }
}

/** The ops without a target, outside the body too: after the body's own changes, into its answer. */
export async function replaceElsewhere(
  exec: ToolExecution,
  ops: Op[],
  editor: Editor,
  outside: () => FindPlace[],
  replace: (hits: FindHits) => Promise<number>,
): Promise<ToolExecution> {
  let all = 0
  const says: string[] = []
  for (const [i, op] of ops.entries()) {
    if (op.op !== 'findReplace' || op.target) continue
    const hits = opHits(op, editor.schema)
    const count = await replace(hits)
    all += count
    const found = (p: PmDocNode) => hits(p.textContent).length > 0
    const left = matchesLeft(placesLeft(editor.state.doc, outside(), found, String(op.replace)))
    const done = count && `${count} replaced in headers, footers, notes and text boxes`
    if (done || left) says.push(`op #${i} findReplace: ${[done, left].filter(Boolean).join('; ')}`)
  }
  const summary = exec.mutated || !all ? exec.summary : t('aiCmdReplacedCount', { count: all })
  const first = exec.mutated || !all ? exec.output : summary
  return { output: [first, ...says].join('\n'), mutated: exec.mutated || all > 0, summary }
}

/** For the answer: where the text is still read. */
function matchesLeft(left: FindPlace[]) {
  if (!left.length) return undefined
  const names = left.slice(0, 20).map(({ name }) => name)
  if (left.length > names.length) names.push(`${left.length - names.length} more`)
  return `matches remain where findReplace does not reach: ${names.join(', ')} (set_header_footer, edit_note, edit_comment and edit_chart change those texts; a text box or other protected block only the user can edit)`
}

function runFindReplace(op: Op, env: RunEnv): OpResult {
  const { tr, schema, ctx, sel } = env
  const find = String(op.find)
  const replace = String(op.replace ?? '')
  const matchCase = op.matchCase !== false
  const blocks = op.target ? matchTarget(tr.doc, targetOf(op), sel) : topLevelBlocks(tr.doc)
  const replacements: Array<{ from: number; to: number; text: string }> = []
  const touchedIndexes = new Set<number>()
  let skippedProtected = 0
  let skippedDeleted = 0

  const engine = usesFindEngine(op)
  const options = findOptions(op)
  const compiled = engine ? compileFind(find, options) : null
  const query = compiled?.ok ? compiled.query : null
  const del = schema.marks.del
  const scoped = op.target ? scopedRange(targetOf(op), sel) : null
  refuseCells('findReplace', scoped, sel)
  // a text block carries its clip; inside a table a selected range clips each cell's text
  const inScope = (b: (typeof blocks)[number], from: number, to: number) =>
    insideClip(b, from, to) &&
    (b.node.isTextblock ||
      !scoped ||
      scoped.from === scoped.to ||
      (from >= scoped.from && to <= scoped.to))
  for (const b of blocks) {
    if (b.node.type.name === 'docProtected') {
      // without a target the places that keep the text are named instead (replaceElsewhere)
      if (op.target && blockText(b.node).includes(find)) skippedProtected++
      continue
    }
    // a table's paragraphs one by one: matching never crosses a cell or paragraph
    for (const p of paragraphsIn(b, scoped)) {
      const deleted = isTrackedDeleted(b.node) || isTrackedDeleted(p.node)
      if (query) {
        for (const match of findInTextblock(p.node, p.pos, query, options)) {
          if (deleted || (del && tr.doc.rangeHasMark(match.from, match.to, del))) skippedDeleted++
          else if (inScope(b, match.from, match.to)) {
            const text = expandReplacement(replace, match, options.mode!)[0]!
            replacements.push({ from: match.from, to: match.to, text })
            touchedIndexes.add(b.index)
          }
        }
        continue
      }
      for (const match of textMatches(p.node, find, matchCase, deleted)) {
        const from = p.pos + 1 + match.offset
        const to = p.pos + 1 + match.end
        if (match.struck) {
          skippedDeleted++
        } else if (inScope(b, from, to)) {
          replacements.push({ from, to, text: replace })
          touchedIndexes.add(b.index)
        }
      }
    }
  }

  const replaceIn = (at: Transaction, r: (typeof replacements)[number]) =>
    r.text ? replaceText(at, r.from, r.to, r.text) : at.delete(r.from, r.to)
  const { doc } = tr
  const free = replacements.filter((r) => locksAllow(doc, (at) => replaceIn(at, r)))
  const locked = replacements.length - free.length
  // apply back-to-front so earlier positions stay valid
  for (const r of [...free].reverse()) replaceIn(tr, r)
  const changed = new Set(free.map(({ from }) => doc.resolve(from).index(0)))
  if (changed.size > 0) {
    for (const b of topLevelBlocks(tr.doc)) {
      if (changed.has(b.index)) markChanged(tr, b.pos, ctx)
    }
  }
  return {
    op: 'findReplace',
    matched: touchedIndexes.size,
    changed: changed.size,
    skippedProtected: skippedProtected + locked,
    skippedDeleted,
    detail: t('aiCmdReplacedCount', { count: free.length }),
    ...(locked && { report: `${locked} match(es) stay in locked content controls` }),
  }
}

export const FIND_REPLACE_RUN: MoreOpRun = {
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if (typeof op.find !== 'string' || op.find === '') return `${where}: find must not be empty`
    if (typeof op.replace !== 'string')
      return `${where}: replace must be a string (empty deletes the match)`
    for (const key of ['matchCase', 'wholeWord'])
      if (op[key] !== undefined && typeof op[key] !== 'boolean')
        return `${where}: ${key} must be a boolean`
    return validateFindPattern(op, where)
  },
  apply: runFindReplace,
}
