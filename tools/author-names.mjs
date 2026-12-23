// SPDX-License-Identifier: Apache-2.0
// Author names of models (docs/spec/author-names.md): a Claude model is named
// `Claude <Family> <version> <effort>`; a work by two models joins both with ` + `. An author
// with no recorded effort was medium (owner, 2026-12-01).

/** the reasoning efforts a Claude name ends with */
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

const FULL = new RegExp(
  `^Claude (Fable|Opus|Sonnet|Haiku) \\d+(\\.\\d+)? (${CLAUDE_EFFORTS.join('|')})$`,
)
/** a part that names a Claude model: a family word, or `Claude` with no name after it (not Claude Debussy) */
const NAMES_CLAUDE = /\b(fable|opus|sonnet|haiku)\b|^claude( code\b.*| \d.*)?$/i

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

/** coding tools that run models of other makers: their works name the model, not the tool */
const TOOLS = { Antigravity: 'Gemini 4' }

/** Why `author` names the tool a model ran in rather than the model, or null (owner, 2026-12-10). */
export function toolNameProblem(author) {
  for (const part of String(author).split(' + ')) {
    const tool = Object.keys(TOOLS).find((name) => part.split(' ')[0] === name)
    if (tool)
      return `write "${part}" with the model's name, not the tool's: "${part.replace(tool, TOOLS[tool])}" (docs/spec/author-names.md)`
  }
  return null
}
