#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Keys of an input method (docs/spec/quality.md, Enter during IME composition): Safari sends
// the Enter that commits a candidate after the composition ended, with `isComposing` false and
// key code 229, so a handler that reads only `event.isComposing` submits half-written text.
// Both are asked in one place, `isComposing(event)` of `@gladoffice/ui/composing`; this scan
// refuses a read of an event's own `isComposing` or a comparison with key code 229 anywhere
// else. A handler with no check at all is not seen: review catches that.
// Upstream engine packages and tests are not read.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const HELPER = 'packages/ui/src/composing.ts'
const ENGINES =
  'docx-engine|pptx-engine|pptx-render|pptx-ops|xlsx-gateway|xlsx-wasm|pdf2docx|html2docx|file-parse|font-metrics|zip-gate'
const SKIP = new RegExp(
  `^packages/(?:${ENGINES})/|/(?:tests?|e2e|__tests__|vendor|node_modules)/|\\.(?:test|spec)\\.|\\.d\\.ts$`,
)
const SOURCE = /\.(?:ts|tsx|js|mjs|svelte)$/
const BARE =
  /\.isComposing\b|\[['"]isComposing['"]\]|\{[^{}]*\bisComposing\b[^{}]*\}\s*=(?![=>])|\b(?:keyCode|which)\s*[!=]==?\s*229\b/
const COMMENT = /^\s*(?:\/\/|\*|\/\*|<!--)/

export const scanned = (file) => file !== HELPER && SOURCE.test(file) && !SKIP.test(file)

/** The numbers of the lines that read the composition state themselves. */
export const bareReads = (text) =>
  text.split('\n').flatMap((line, i) => (!COMMENT.test(line) && BARE.test(line) ? [i + 1] : []))

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = execFileSync(
    'git',
    ['grep', '--untracked', '-lE', 'isComposing|229', '--', 'apps', 'packages'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
    .split('\n')
    .filter(scanned)
  const problems = files.flatMap((file) =>
    bareReads(readFileSync(join(ROOT, file), 'utf8')).map((line) => `${file}:${line}`),
  )
  if (problems.length) {
    console.error(
      'Ask isComposing(event) from @gladoffice/ui/composing instead of event.isComposing or\n' +
        'key code 229 (docs/spec/quality.md, Enter during IME composition):\n',
    )
    for (const problem of problems) console.error(`  ${problem}`)
    process.exit(1)
  }
  console.log('check:composing: every composition check goes through the shared helper.')
}
