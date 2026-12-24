// SPDX-License-Identifier: Apache-2.0
import type { Node as PmNode } from '@tiptap/pm/model'
import { TableMap } from '@tiptap/pm/tables'
import type { AgentToolDef } from '../shared/ipc'
import { blockNumber } from './block-numbers'
import { liveMatches } from './doc-utils'
import type { FindPlace } from './ops'
import type { AiCommentsAccess, AiHeaderFooterAccess } from './tools'
import type { AiNotesAccess } from './note-ops'
import {
  LEAF_CHAR,
  RESULTS_LIST_CAP,
  compileFind,
  findInDoc,
  matchContext,
  type FindMode,
  type FindOptions,
} from '../editor/find'

/** The texts findReplace does not change, for its answer. */
export const textOutsideBody = (
  hf?: AiHeaderFooterAccess,
  notes?: AiNotesAccess,
  comments?: AiCommentsAccess,
  sections?: readonly number[],
): FindPlace[] => [
  ...(hf?.texts?.(sections) ?? []),
  ...(['footnote', 'endnote'] as const).flatMap((kind) =>
    (notes?.list(kind) ?? []).map((n) => ({ name: `${kind} ${n.id}`, text: n.text })),
  ),
  ...(comments?.list() ?? []).map((c) => ({ name: `comment ${c.id}`, text: c.text })),
]

/**
 * find_text: the Find panel's search engine (editor/find.ts) as a read-only agent
 * tool. It reports where the matches are, so the model can address them with
 * block indexes (apply_ops target, add_comment text/occurrence, insertField afterText).
 */
export const FIND_TEXT_TOOL: AgentToolDef = {
  name: 'find_text',
  description:
    'Search the document body like the Find panel and list the matches: block index, table cell (when the match is inside a table), character offset in the paragraph (a picture, field or line break counts as one character), which occurrence of that text it is within the block (none for a tracked deletion), and the surrounding words. Read-only: it never changes the document. Use it to locate passages before editing, commenting or styling them; findReplace / setMatchedFont in apply_ops do the edits. Headers, footers, notes, text boxes and protected blocks (pictures, fields, charts) are not searched.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'text or pattern to find' },
      mode: {
        type: 'string',
        enum: ['literal', 'wildcard', 'regex'],
        description:
          'literal (default; ^t tab, ^l line break, ^p paragraph end), wildcard (Word wildcards: ? any character, * any run, [a-c], <word start, word end>, {n,m}) or regex (JavaScript regular expression)',
      },
      matchCase: { type: 'boolean', description: 'default false' },
      wholeWord: { type: 'boolean', description: 'only whole words; default false' },
      maxResults: {
        type: 'integer',
        description: `number of matches to list (default 50, at most ${RESULTS_LIST_CAP}); the total is always counted`,
      },
    },
    required: ['query'],
  },
}

const MODES: readonly FindMode[] = ['literal', 'wildcard', 'regex']
const COMPILE_ERRORS: Record<string, string> = {
  empty: 'query must not be empty',
  'invalid-pattern': 'the pattern is not valid',
  'paragraph-mark-position': '^p may only start or end the query',
}

/** top-level block index and, inside a table, the 0-based grid cell of a document position */
function locate(doc: PmNode, pos: number): { block: number; cell?: { row: number; col: number } } {
  const $pos = doc.resolve(pos)
  const block = $pos.index(0)
  for (let depth = 1; depth <= $pos.depth; depth++) {
    const role = $pos.node(depth).type.spec.tableRole
    if (role !== 'cell' && role !== 'header_cell') continue
    const table = $pos.node(depth - 2)
    const rect = TableMap.get(table).findCell($pos.before(depth) - $pos.start(depth - 2))
    return { block, cell: { row: rect.top, col: rect.left } }
  }
  return { block }
}

const quote = (text: string) => JSON.stringify(text.replaceAll(LEAF_CHAR, ' '))

/** The tool's output text, or an error message for a bad query. */
export function findText(
  doc: PmNode,
  input: Record<string, unknown>,
  maxChars: number,
): { output: string } | { error: string } {
  const query = typeof input.query === 'string' ? input.query : ''
  if (!query) return { error: 'query must not be empty' }
  const mode = input.mode === undefined ? 'literal' : input.mode
  if (!MODES.includes(mode as FindMode)) return { error: 'mode must be literal, wildcard or regex' }
  for (const key of ['matchCase', 'wholeWord'] as const)
    if (input[key] !== undefined && typeof input[key] !== 'boolean')
      return { error: `${key} must be a boolean` }
  const limit = input.maxResults === undefined ? 50 : Number(input.maxResults)
  if (!Number.isInteger(limit) || limit < 1 || limit > RESULTS_LIST_CAP)
    return { error: `maxResults must be an integer between 1 and ${RESULTS_LIST_CAP}` }
  const options: FindOptions = {
    matchCase: input.matchCase === true,
    wholeWord: input.wholeWord === true,
    mode: mode as FindMode,
  }
  const compiled = compileFind(query, options)
  if (!compiled.ok) return { error: COMPILE_ERRORS[compiled.error] ?? compiled.error }
  const matches = findInDoc(doc, compiled.query, options)
  if (matches.length === 0) return { output: `No match for ${JSON.stringify(query)}.` }
  const del = doc.type.schema.marks.del
  const lines: string[] = []
  let size = 0
  let shown = 0
  for (const match of matches.slice(0, limit)) {
    const where = locate(doc, match.from)
    const $from = doc.resolve(match.from)
    const start = match.from - $from.parentOffset
    const occurrence =
      liveMatches($from.parent, match.text).findIndex((hit) => start + hit.from === match.from) + 1
    const context = matchContext(match)
    const notes = [
      `block ${blockNumber(doc, where.block)}`,
      ...(where.cell ? [`table cell row ${where.cell.row} col ${where.cell.col}`] : []),
      `offset ${match.offset}`,
      ...(occurrence ? [`occurrence ${occurrence}`] : []),
      ...(del && doc.rangeHasMark(match.from, match.to, del) ? ['tracked deletion'] : []),
    ]
    const line = `- ${notes.join(', ')}: ${quote(match.text)} in "${context.before}[${context.hit}]${context.after}"`
    if (size + line.length > maxChars) break
    lines.push(line)
    size += line.length + 1
    shown++
  }
  const head =
    shown < matches.length
      ? `${matches.length} matches; the first ${shown} are listed (narrow the query or raise maxResults for more):`
      : `${matches.length} match${matches.length === 1 ? '' : 'es'}:`
  return { output: [head, ...lines].join('\n') }
}
