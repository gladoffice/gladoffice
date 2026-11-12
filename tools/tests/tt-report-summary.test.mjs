// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Trusted Types (step 2)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { manifestSources, summarise, table } from '../tt-report-summary.mjs'

const line = (report) => JSON.stringify(report)
const LINES = [
  line({
    directive: 'require-trusted-types-for',
    sample: 'Element innerHTML|<svg>',
    source: 'http://127.0.0.1:4174/assets/docs-AbC.js',
  }),
  line({
    directive: 'require-trusted-types-for',
    sample: 'Element innerHTML|<b>',
    source: 'http://127.0.0.1:4174/assets/docs-AbC.js',
  }),
  line({
    directive: 'require-trusted-types-for',
    sample: 'Worker constructor|http://127.0.0.1:4174/assets/w.js',
    source: 'http://127.0.0.1:4174/assets/index-X.js',
  }),
  line({
    directive: 'trusted-types',
    sample: 'iconify',
    source: 'http://127.0.0.1:4174/assets/mermaid-Q.js',
  }),
  line({ directive: 'require-trusted-types-for', sample: 'Document write|<p>' }),
  'not json',
  '',
]

test('a collection run is counted by sink and source file, with sources from the manifest', () => {
  const sources = manifestSources({
    'apps/docs/src/web/mount.ts': { file: 'assets/docs-AbC.js', src: 'apps/docs/src/web/mount.ts' },
  })
  const rows = summarise(LINES, sources)
  assert.deepEqual(rows[0], {
    sink: 'Element innerHTML',
    source: 'assets/docs-AbC.js (apps/docs/src/web/mount.ts)',
    count: 2,
  })
  assert.deepEqual(
    rows.slice(1).map((r) => `${r.sink} @ ${r.source}`),
    [
      'Document write @ (inline or unknown)',
      'policy iconify @ assets/mermaid-Q.js',
      'Worker constructor @ assets/index-X.js',
    ],
  )
  const printed = table(rows)
  assert.match(printed, /^Sink\s+Source\s+Count$/m)
  assert.match(printed, /5 reports$/)
})
