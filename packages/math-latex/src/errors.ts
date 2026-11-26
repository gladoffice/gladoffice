// SPDX-License-Identifier: Apache-2.0
/**
 * What is wrong with a formula and where (docs/spec/equations.md, Error messages). The
 * message is English, for logs, the CLI and AI ops; an editor says it in the UI language
 * from `code`, `detail` and `pos` (the 0-based offset into the LaTeX the caller passed).
 */
export type LatexErrorCode =
  | 'unknown-command'
  | 'unknown-environment'
  | 'missing-close-brace'
  | 'unexpected-close-brace'
  | 'missing-argument'
  | 'missing-right'
  | 'unexpected-right'
  | 'missing-end'
  | 'mismatched-end'
  | 'bad-delimiter'
  | 'missing-close-bracket'
  | 'unexpected-character'

const MESSAGES: Record<LatexErrorCode, (detail: string) => string> = {
  'unknown-command': (d) => `Unsupported command: ${d}`,
  'unknown-environment': (d) => `Unsupported environment: ${d}`,
  'missing-close-brace': () => 'Missing matching }',
  'unexpected-close-brace': () => 'Unexpected }',
  'missing-argument': (d) => `${d} needs an argument`,
  'missing-right': () => '\\left is missing a matching \\right',
  'unexpected-right': (d) => `${d} has no matching \\left`,
  'missing-end': (d) => `\\begin{${d}} is missing \\end{${d}}`,
  'mismatched-end': (d) => `\\end{${d}} does not match the open environment`,
  'bad-delimiter': (d) => `Unsupported delimiter: ${d}`,
  'missing-close-bracket': () => 'Missing matching ]',
  'unexpected-character': (d) => `Cannot parse: "${d}"`,
}

export class LatexError extends Error {
  readonly code: LatexErrorCode
  /** 0-based offset of the problem in the LaTeX source */
  readonly pos: number
  /** the command, environment or character concerned ('' when none) */
  readonly detail: string

  constructor(code: LatexErrorCode, pos: number, detail = '') {
    super(`${MESSAGES[code](detail)} (at character ${pos + 1})`)
    this.name = 'LatexError'
    this.code = code
    this.pos = pos
    this.detail = detail
  }
}
