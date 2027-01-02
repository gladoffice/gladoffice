// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { type JsonSchema, type OpCatalogBody, signatureOf } from '@gladoffice/platform/op-catalog'

/**
 * The text op catalog (docs/spec/ai.md, Operation catalogs): line-numbered edits
 * shared by the CLI and MCP server (`gladoffice text apply`) and the Code & Text agent.
 * No DOM and no Node APIs. What runs the ops is in `text-apply.ts`, which the editor loads
 * with the first edit: only this catalog is in its first open.
 */

export interface TextFile {
  lines: string[]
  eol: '\n' | '\r\n'
  bom: boolean
  finalNewline: boolean
  /** Each line's terminator when a disk file mixes LF and CRLF. */
  ends?: ('\n' | '\r\n')[]
}

const line = z.number().int().min(1).describe('1-based line number')
/** the lines an op changes; without them, all */
const range = {
  from: line.optional().describe('first 1-based line (default 1)'),
  to: line.optional().describe('last 1-based line, inclusive (default: the last of the file)'),
}
const language = z.string().optional().describe('language tag whose rules apply (default en)')

export const OP_SCHEMAS = {
  replaceLines: z
    .object({
      op: z.literal('replaceLines'),
      from: line,
      to: line.describe('last line replaced (inclusive)'),
      text: z.string().describe('the new lines ("" deletes the range)'),
    })
    .describe('Replace lines from..to (inclusive) with text'),
  insert: z
    .object({
      op: z.literal('insert'),
      line: z.number().int().min(1).describe('insert before this line; line count + 1 appends'),
      text: z.string(),
    })
    .describe('Insert lines before a line'),
  replaceText: z
    .object({
      op: z.literal('replaceText'),
      find: z.string().min(1).describe('exact text to find (may span lines with \\n)'),
      replace: z.string(),
      all: z
        .boolean()
        .optional()
        .describe('replace every occurrence (default: exactly one must exist)'),
      regex: z
        .boolean()
        .optional()
        .describe(
          'find is a JavaScript regular expression (^ and $ match at each line); replace takes $1, $<name> and $&',
        ),
    })
    .describe('Replace exact text or a regex match; without all, it must occur exactly once'),
  applyDiff: z
    .object({
      op: z.literal('applyDiff'),
      diff: z.string().describe('a unified diff of this one file (---/+++ headers optional)'),
    })
    .describe('Apply a unified diff; every hunk must match the current text'),
  changeCase: z
    .object({
      op: z.literal('changeCase'),
      case: z.enum(['upper', 'lower', 'title', 'sentence']),
      language,
      ...range,
    })
    .describe(
      'Change the case; an English title keeps its short words small, NASA and iPhone stay',
    ),
  sortLines: z
    .object({
      op: z.literal('sortLines'),
      language,
      descending: z.boolean().optional(),
      ...range,
    })
    .describe('Sort lines in the order of a language, numbers in them by value'),
  removeDuplicateLines: z
    .object({ op: z.literal('removeDuplicateLines'), ...range })
    .describe('Keep the first of equal lines; empty lines stay'),
  removeEmptyLines: z
    .object({ op: z.literal('removeEmptyLines'), ...range })
    .describe('Remove lines that are empty or only spaces'),
  trimLines: z
    .object({ op: z.literal('trimLines'), ...range })
    .describe('Remove the spaces at both ends of each line'),
} as const

/** Examples by op, for a five-line file (alpha … epsilon); the guide prints them. */
const EXAMPLES: Partial<Record<keyof typeof OP_SCHEMAS, string[]>> = {
  replaceLines: ['{"op":"replaceLines","from":2,"to":3,"text":"BETA\\nGAMMA"}'],
  insert: ['{"op":"insert","line":1,"text":"# Greek letters"}'],
  replaceText: [
    '{"op":"replaceText","find":"delta","replace":"Delta"}',
    '{"op":"replaceText","find":"^(\\\\w+)a$","replace":"$1A","regex":true,"all":true}',
  ],
  changeCase: ['{"op":"changeCase","case":"title","from":1,"to":1}'],
  sortLines: ['{"op":"sortLines","language":"de","descending":true}'],
}

export type TextOpName = keyof typeof OP_SCHEMAS
export const OP_NAMES = Object.keys(OP_SCHEMAS) as TextOpName[]
export type TextOp = { [K in TextOpName]: z.infer<(typeof OP_SCHEMAS)[K]> }[TextOpName]

let cached: OpCatalogBody | undefined

/** The text catalog without the CLI's fingerprint: one entry per op with its JSON schema. */
export function textOpCatalogBody(): OpCatalogBody {
  cached ??= {
    domain: 'text',
    groups: [
      {
        name: 'edit',
        summary: 'line ranges, exact text, unified diffs, case, sorting and cleaning of lines',
        ops: [...OP_NAMES],
      },
    ],
    ops: OP_NAMES.map((op) => {
      const schema = z.toJSONSchema(OP_SCHEMAS[op], { io: 'input' }) as JsonSchema
      return {
        op,
        group: 'edit',
        signature: signatureOf(schema),
        note: OP_SCHEMAS[op].description,
        schema,
        ...(EXAMPLES[op] ? { examples: EXAMPLES[op] } : {}),
      }
    }),
  }
  return cached
}

/** The introduction of `guide text`, before the op list. */
export const TEXT_GUIDE_INTRO = [
  'Text ops (`gladoffice text apply --ops`): a JSON array; every entry has "op".',
  'Line numbers are 1-based and refer to the text as the previous ops left it; `gladoffice text read` numbers the lines.',
  'The batch is atomic: one rejected op writes nothing. The file keeps its line ending and byte-order mark.',
]
