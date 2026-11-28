// SPDX-License-Identifier: Apache-2.0
// The Word corpus sweep (docs/spec/gladdoc.md, Acceptance): every docx of an external corpus
// round-trips through the codec (normalised parts equal, the Docs engine's model identical),
// reported per feature flag of the corpus manifest. The corpus is untrusted data outside the
// repository: it is only read, by the codec and the engine.
//
//   bun packages/gladdoc/tools/word-corpus.ts [corpus dir] [--all] [--limit N] [--out file.json]
import { writeFileSync } from 'node:fs'
import { readCorpusManifest } from '../../../tools/corpus/office-manifest'
import { runCorpus, type CorpusResult } from '../tests/corpus'

const { files, flag } = readCorpusManifest('docx')
const results: CorpusResult[] = await runCorpus(files, (r, i) => {
  if (!r.ok)
    console.log(
      `FAIL ${i + 1}/${files.length} ${r.path.split('/').pop()}: ${r.stage} ${r.detail.slice(0, 300)}`,
    )
  else if ((i + 1) % 100 === 0) console.log(`${i + 1}/${files.length}`)
})
const byFlag = new Map<string, { pass: number; fail: number }>()
for (const r of results)
  for (const f of ['(all)', ...r.flags]) {
    const s = byFlag.get(f) ?? { pass: 0, fail: 0 }
    s[r.ok ? 'pass' : 'fail']++
    byFlag.set(f, s)
  }
console.log('\n| flag | pass | fail |\n| --- | --- | --- |')
for (const [f, s] of [...byFlag].sort((a, b) => b[1].pass + b[1].fail - (a[1].pass + a[1].fail)))
  console.log(`| ${f} | ${s.pass} | ${s.fail} |`)
const out = flag('--out')
if (out) writeFileSync(out, JSON.stringify(results, null, 1))
