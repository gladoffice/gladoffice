// SPDX-License-Identifier: Apache-2.0
/**
 * Runs one opt-in corpus sweep (docs/spec/architecture.md, Corpus round trips) over
 * CORPUS_DIRS, or over fixtures/corpus when CORPUS_DIRS is not set:
 *
 *   node tools/corpus/sweep.mjs <docs|sheets|pdf> [more vitest arguments]
 *
 * CORPUS_LIMIT, CORPUS_REPORT and CORPUS_PROGRESS pass through (tools/corpus/corpus.mjs).
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../packs/packs-lib.mjs'
import { CORPUS_ROOT } from './fetch.mjs'

const SWEEPS = {
  docs: 'tests/corpus-roundtrip.test.ts',
  sheets: 'tests/corpus-roundtrip.test.ts',
  pdf: 'tests/engine/corpus-roundtrip.test.ts',
}
const [app, ...rest] = process.argv.slice(2)
if (!app || !(app in SWEEPS)) {
  console.error(
    `usage: node tools/corpus/sweep.mjs <${Object.keys(SWEEPS).join('|')}> [vitest arguments]`,
  )
  process.exit(2)
}
const dirs = process.env.CORPUS_DIRS || CORPUS_ROOT
if (!process.env.CORPUS_DIRS && !existsSync(join(CORPUS_ROOT, 'docx')))
  console.warn('fixtures/corpus has no files yet: run `bun run corpus:fetch` first')
const result = spawnSync(
  process.execPath,
  [
    join(REPO_ROOT, 'node_modules/vitest/vitest.mjs'),
    'run',
    SWEEPS[app],
    '--maxWorkers=1',
    ...rest,
  ],
  {
    cwd: join(REPO_ROOT, 'apps', app),
    env: { ...process.env, CORPUS_DIRS: dirs },
    stdio: 'inherit',
  },
)
process.exit(result.status ?? 1)
