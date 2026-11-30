// SPDX-License-Identifier: Apache-2.0
// Author names of models (docs/spec/author-names.md): a Claude model is named
// `Claude <Family> <version> <effort>`; a work by two models joins both with ` + `.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** the reasoning efforts a Claude name ends with */
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

const FULL = new RegExp(
  `^Claude (Fable|Opus|Sonnet|Haiku) \\d+(\\.\\d+)? (${CLAUDE_EFFORTS.join('|')})$`,
)
/** a part that names a Claude model: a family word, or `Claude` alone (not Claude Debussy) */
const NAMES_CLAUDE = /\b(fable|opus|sonnet|haiku)\b|^claude$/i

const UNKNOWN_FILE = fileURLToPath(new URL('./author-effort-unknown.json', import.meta.url))

/**
 * Why `author` names a Claude model in a form other than the full one, or null. Each part of
 * a two-model name (` + `) is checked on its own; other makers and people pass.
 */
export function claudeNameProblem(author) {
  for (const part of String(author).split(' + ')) {
    if (!NAMES_CLAUDE.test(part) || FULL.test(part)) continue
    return `write "${part}" as "Claude <Family> <version> <effort>" (effort ${CLAUDE_EFFORTS.join(', ')}), e.g. "Claude Opus 5.5 medium" (docs/spec/author-names.md)`
  }
  return null
}

/** the items whose effort is not known yet, by library: id -> the author they carry today */
export function readUnknownAuthors(file = UNKNOWN_FILE) {
  const { libraries } = JSON.parse(readFileSync(file, 'utf8'))
  return libraries
}

/**
 * Why the author of item `id` of `library` breaks the rule, or null: a full Claude name, a
 * maker that is not Claude, or an item the allow-list names with exactly this author.
 */
export function authorNameProblem(library, id, author, unknown = readUnknownAuthors()) {
  const problem = claudeNameProblem(author)
  if (!problem) return null
  return unknown[library]?.[id] === author ? null : problem
}
