// SPDX-License-Identifier: Apache-2.0
// The Excel corpus sweep (docs/spec/gladsheet.md, Acceptance): every xlsx of an external corpus
// round-trips through the codec (the check passes, compare.ts's reading is equal, the files are
// a fixed point), reported per feature flag of the corpus manifest. The corpus is untrusted data
// outside the repository: it is only read. Each file has a time limit (a worker that runs over
// it is replaced).
//
//   bun packages/gladsheet/tools/excel-corpus.ts [corpus dir] [--all] [--limit N]
//     [--timeout seconds] [--out file.json]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { CorpusResult } from '../tests/corpus'

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const dir =
  args.find((a) => !a.startsWith('--') && existsSync(a)) ??
  join(import.meta.dirname, '../../../../tmp/office-corpus')
const manifest = join(dir, 'MANIFEST.tsv')
if (!existsSync(manifest)) {
  console.log(`no corpus at ${dir}`)
  process.exit(0)
}
const rows = readFileSync(manifest, 'utf8')
  .split('\n')
  .slice(1)
  .filter(Boolean)
  .map((l) => l.split('\t'))
const files = rows
  .filter((r) => r[8] === 'xlsx' && (args.includes('--all') || r[10] === 'high'))
  .map((r) => ({ path: join(dir, r[1]!), flags: (r[7] ?? '').split(',').filter(Boolean) }))
  .slice(0, Number(flag('--limit') ?? Infinity))
const limitMs = Number(flag('--timeout') ?? 120) * 1000
const workerUrl = new URL('./excel-corpus-worker.ts', import.meta.url)

let worker = new Worker(workerUrl)
function run(f: { path: string; flags: string[] }): Promise<CorpusResult> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      worker.removeAllListeners('message')
      void worker.terminate()
      worker = new Worker(workerUrl)
      resolve({
        ...f,
        ok: false,
        stage: 'timeout',
        detail: `over ${limitMs / 1000} s`,
        raw: 0,
        ms: limitMs,
      })
    }, limitMs)
    worker.once('message', (res: CorpusResult) => {
      clearTimeout(timer)
      resolve(res)
    })
    worker.postMessage(f)
  })
}

const results: CorpusResult[] = []
for (const [i, f] of files.entries()) {
  const r = await run(f)
  results.push(r)
  if (!r.ok)
    console.log(
      `FAIL ${i + 1}/${files.length} ${r.path.split('/').pop()}: ${r.stage} ${r.detail.slice(0, 300)}`,
    )
  else if ((i + 1) % 100 === 0) console.log(`${i + 1}/${files.length}`)
}
await worker.terminate()

const count = (pred: (r: CorpusResult) => boolean) => results.filter(pred).length
console.log(
  `\nfiles ${results.length}, ok ${count((r) => r.ok && r.stage.startsWith('ok'))}` +
    ` (fixed point only ${count((r) => r.stage === 'ok-fixpoint')}), refused ${count((r) => r.stage === 'refused')},` +
    ` diff ${count((r) => r.stage === 'facts' || r.stage === 'fixpoint')}, errors ${count((r) => !r.ok && !['facts', 'fixpoint'].includes(r.stage))},` +
    ` sheets kept raw ${results.reduce((s, r) => s + r.raw, 0)}`,
)
const byStage = new Map<string, number>()
for (const r of results) byStage.set(r.stage, (byStage.get(r.stage) ?? 0) + 1)
console.log([...byStage].map(([s, n]) => `${s} ${n}`).join(', '))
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
