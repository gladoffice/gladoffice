// SPDX-License-Identifier: Apache-2.0
// findReplace's checks and changes (docs/spec/docs-shared-agent.md): loaded on use with the other
// more-ops (more-op-catalog.ts, where its signature stays from first open: the agent's most used op).
import type { Node as PmDocNode } from '@tiptap/pm/model'
import type { FindPlace, Op, OpResult, RunEnv } from './ops'
import type { MoreOpRun } from './more-op-catalog'
import { t } from '../i18n/locale'
import { blockNumber } from './block-numbers'
import { isTrackedDeleted } from './doc-utils'
import {
  compileFind,
  expandReplacement,
  findInTextblock,
  type FindMode,
  type FindOptions,
} from '../editor/find'
import { validateShape } from './ops/validate'
import {
  topLevelBlocks,
  blockText,
  matchTarget,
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

/** For the answer: where the text is still read, as findReplace changes body text only. */
function matchesLeft(places: FindPlace[], found: (paragraph: PmDocNode) => boolean, env: RunEnv) {
  const { schema } = env
  const left = places.filter(({ text }) =>
    text
      .split('\n')
      .some((line) => line && found(schema.nodes.docParagraph!.create(null, schema.text(line)))),
  )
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
  const places: FindPlace[] = op.target ? [] : (ctx.outsideBody?.() ?? [])
  const blocks = op.target ? matchTarget(tr.doc, targetOf(op), sel) : topLevelBlocks(tr.doc)
  const replacements: Array<{
    from: number
    to: number
    marks: PmDocNode['marks']
    text: string
  }> = []
  const touchedIndexes = new Set<number>()
  let skippedProtected = 0
  let skippedDeleted = 0

  const engine = usesFindEngine(op)
  const options = findOptions(op)
  const compiled = engine ? compileFind(find, options) : null
  const query = compiled?.ok ? compiled.query : null
  const del = schema.marks.del
  const scoped = op.target ? scopedRange(targetOf(op), sel) : null
  if (scoped === sel && sel.cells) {
    throw new Error(
      'findReplace: several table cells are selected; select text in one cell, or target the table',
    )
  }
  // a text block carries its clip; inside a table a selected range clips each cell's text
  const inScope = (b: (typeof blocks)[number], from: number, to: number) =>
    insideClip(b, from, to) &&
    (b.node.isTextblock ||
      !scoped ||
      scoped.from === scoped.to ||
      (from >= scoped.from && to <= scoped.to))
  for (const b of blocks) {
    if (b.node.type.name === 'docProtected') {
      if (!op.target)
        places.push({
          name: `block ${blockNumber(tr.doc, b.index)}`,
          text: String(b.node.attrs.previewText ?? ''),
        })
      if (blockText(b.node).includes(find)) skippedProtected++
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
            const marks = tr.doc.nodeAt(match.from)?.marks ?? []
            replacements.push({ from: match.from, to: match.to, marks, text })
            touchedIndexes.add(b.index)
          }
        }
        continue
      }
      for (const match of textMatches(p.node, find, matchCase, deleted)) {
        const from = p.pos + 1 + match.offset
        if (match.struck) {
          skippedDeleted++
        } else if (inScope(b, from, from + find.length)) {
          replacements.push({ from, to: from + find.length, marks: match.marks, text: replace })
          touchedIndexes.add(b.index)
        }
      }
    }
  }

  // apply back-to-front so earlier positions stay valid
  for (const r of [...replacements].reverse()) {
    if (r.text) tr.replaceWith(r.from, r.to, schema.text(r.text, r.marks))
    else tr.delete(r.from, r.to)
  }
  if (touchedIndexes.size > 0) {
    for (const b of topLevelBlocks(tr.doc)) {
      if (touchedIndexes.has(b.index)) markChanged(tr, b.pos, ctx)
    }
  }
  return {
    op: 'findReplace',
    matched: touchedIndexes.size,
    changed: touchedIndexes.size,
    skippedProtected,
    skippedDeleted,
    detail: t('aiCmdReplacedCount', { count: replacements.length }),
    report: matchesLeft(
      places,
      (p) =>
        query
          ? findInTextblock(p, 0, query, options).length > 0
          : textMatches(p, find, matchCase, false).length > 0,
      env,
    ),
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
