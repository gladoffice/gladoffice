#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Repository-wide English-only guard: no Chinese may appear in tracked code
// comments or documentation prose. Catch violations in the change that
// introduces them.
//
// Functional CJK string literals are fine (i18n resources, test fixture
// text, zh-UI matchers), as are the AI prompt guides (runtime resources that
// legitimately show CJK examples) and the delivery import's model-job prompts, translated READMEs under an i18n directory,
// the language-switcher line that names those translations, the NOTICE.md attributions
// and the language table in docs/spec/i18n.md, which names each language in itself.
// In TODO.md and in markup, style and workflow comments, Chinese that is itself the
// subject (a search term, a UI label) goes inside backticks or straight double quotes.
// Music catalogue titles keep their original spelling; report prose stays English.
// Modified by GladOffice.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const HAN = /[\u3400-\u9fff]/
// Kana and Cyrillic as prose (two hiragana, two words); a comment often names a single glyph.
const OTHER_PROSE = /[\u3041-\u309f]{2}|[\u0400-\u04ff]{2,}\s+[\u0400-\u04ff]{2,}/
const QUOTED = /`[^`]*`|"[^"]*"/g
const QUOTED_OR_SINGLE = /`[^`]*`|"[^"]*"|(?<!\w)'[^']*'/g
// a `/*` glued to other text is a value such as accept="image/*", not a comment
const MARKUP_COMMENT = /(?<=^|[\s{};(])\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(?<=^|\s)\/\/.*$/gm

/** the file with everything but its comments blanked, line numbers kept */
function commentsOnly(source) {
  let kept = ''
  let end = 0
  for (const { 0: comment, index } of source.matchAll(MARKUP_COMMENT)) {
    kept += source.slice(end, index).replace(/[^\n]/g, '') + comment
    end = index + comment.length
  }
  return kept
}

/** line index → its text, for the later lines of the block comments that begin a line */
function blockLines(source) {
  const out = new Map()
  for (const { 0: comment, index } of source.matchAll(/^[ \t]*\/\*[\s\S]*?\*\//gm)) {
    const first = source.slice(0, index).split('\n').length - 1
    comment.split('\n').forEach((text, i) => i && out.set(first + i, text))
  }
  return out
}

// the file list outgrows spawnSync's 1 MiB default buffer (thousands of templates and pictures)
const git = spawnSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
if (git.status !== 0) {
  console.error(git.error?.message ?? git.stderr)
  process.exit(git.status ?? 1)
}
const root = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout.trim()

const violations = []
for (const file of git.stdout.trim().split('\n')) {
  const isCode = /\.(ts|tsx|mjs|cjs|js|rs)$/.test(file)
  const isHashCode = /\.(py|sh)$/.test(file)
  const isMarkup = /\.(svelte|astro|css)$/.test(file)
  const isYaml = /\.(ya?ml|toml)$/.test(file)
  const isDoc =
    /\.(md|html?)$/.test(file) &&
    !file.includes('/ai/prompts/') &&
    !file.includes('/delivery/prompts/') &&
    !file.includes('/i18n/') &&
    // quotes the Hanazono font's Reserved Font Names exactly as its licence spells them
    file !== 'NOTICE.md'
  if (!isCode && !isHashCode && !isMarkup && !isYaml && !isDoc) continue
  // a sparse worktree leaves some tracked files out
  if (!existsSync(join(root, file))) continue
  const source = readFileSync(join(root, file), 'utf8')
  const lines = (isMarkup ? commentsOnly(source) : source).split('\n')
  const blocks = isCode ? blockLines(source) : new Map()
  const quotable = isMarkup || isYaml || file === 'TODO.md'
  lines.forEach((line, index) => {
    const docLine =
      file === 'packages/music-library/reports/popularity.md' && line.startsWith('| classical-')
        ? line
            .split('|')
            .filter((_, column) => column !== 2)
            .join('|')
        : line
    const text =
      isDoc || isMarkup
        ? docLine
        : isYaml
          ? line.match(/(?:^|\s)#(.*)$/)?.[1]
          : isHashCode
            ? line.match(/(?:^|[^'"])#(.*)$/)?.[1]
            : blocks.has(index)
              ? // a line comment may follow the closing `*/`
                blocks.get(index) + (line.match(/\*\/(?:.*[^:'"])?\/\/(.*)$/)?.[1] ?? '')
              : (line.match(/(?:^|[^:'"])\/\/(.*)$/) ??
                  line.match(/^\s*\*(.*)$/) ??
                  line.match(/\/\*(.*)$/))?.[1]
    const languageTable = file === 'docs/spec/i18n.md' && line.trimStart().startsWith('|')
    const prose = quotable ? text?.replace(QUOTED, '') : text
    if (
      prose !== undefined &&
      (HAN.test(prose) || OTHER_PROSE.test(text?.replace(QUOTED_OR_SINGLE, '') ?? '')) &&
      !line.includes('lang-switcher') &&
      !languageTable
    ) {
      violations.push(`  ${file}:${index + 1}: ${line.trim()}`)
    }
  })
}

if (violations.length > 0) {
  console.error(
    `Chinese text found in code comments or docs:\n${violations.join('\n')}\n` +
      'Comments and documentation must be English-only. Move CJK text into ' +
      'string literals or rewrite the comment in English.',
  )
  process.exit(1)
}
console.log('check-english-comments: OK')
