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
// the language-switcher line that names those translations, the maintainer's
// own progress ledger (TODO.md), the NOTICE.md attributions and the
// language table in docs/spec/i18n.md, which names each language in itself.
// Music catalogue titles keep their original spelling; report prose stays English.
// Modified by GladOffice.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const HAN = /[\u3400-\u9fff]/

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
  const isDoc =
    /\.(md|html?)$/.test(file) &&
    !file.includes('/ai/prompts/') &&
    !file.includes('/delivery/prompts/') &&
    !file.includes('/i18n/') &&
    file !== 'TODO.md' &&
    // quotes the Hanazono font's Reserved Font Names exactly as its licence spells them
    file !== 'NOTICE.md'
  if (!isCode && !isHashCode && !isDoc) continue
  // a sparse worktree leaves some tracked files out
  if (!existsSync(join(root, file))) continue
  const lines = readFileSync(join(root, file), 'utf8').split('\n')
  lines.forEach((line, index) => {
    const docLine =
      file === 'packages/music-library/reports/popularity.md' && line.startsWith('| classical-')
        ? line
            .split('|')
            .filter((_, column) => column !== 2)
            .join('|')
        : line
    const text = isDoc
      ? docLine
      : isHashCode
        ? line.match(/(?:^|[^'"])#(.*)$/)?.[1]
        : (line.match(/(?:^|[^:'"])\/\/(.*)$/) ??
            line.match(/^\s*\*(.*)$/) ??
            line.match(/\/\*(.*)$/))?.[1]
    const languageTable = file === 'docs/spec/i18n.md' && line.trimStart().startsWith('|')
    if (text !== undefined && HAN.test(text) && !line.includes('lang-switcher') && !languageTable) {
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
