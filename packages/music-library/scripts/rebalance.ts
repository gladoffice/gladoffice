// SPDX-License-Identifier: Apache-2.0
/**
 * bun scripts/rebalance.ts [--write] [--workers 1..3] [--only id,id]
 * Re-balance the library for the compressed master (docs/spec/music-library.md,
 * Re-balance for the compressed master): every piece but the source-tagged classical
 * imports is rendered in full with its master and moved by one common track gain to the
 * library level. Without --write it only measures and prints the spread.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { parseMusicFile, serialize } from '@gladoffice/music-core'
import type { LibraryCatalog, LibraryPiece } from '../src/catalog'
import { instrumentsOf } from './import-core'
import type { Balanced, Metrics } from './reorchestrate-render'
import { PACKAGE, loadLyricsDeliveries } from './names'

const args = process.argv.slice(2)
const arg = (name: string) => {
  const i = args.indexOf(name)
  return i < 0 ? undefined : args[i + 1]
}
const write = args.includes('--write')
// the lyrics deliveries are checked before any score is written (Lyrics)
if (write) loadLyricsDeliveries()
const workers = Number(arg('--workers') ?? 2)
if (!Number.isInteger(workers) || workers < 1 || workers > 3)
  throw new Error('--workers must be 1, 2 or 3')
const only = arg('--only')?.split(',')
const library = join(PACKAGE, 'library')
const catalog = JSON.parse(readFileSync(join(library, 'catalog.json'), 'utf8')) as LibraryCatalog
/** source-tagged classical imports keep their own preview gain */
const classical = (id: string) => existsSync(join(PACKAGE, 'classical', `${id}.json`))
const queue = catalog.pieces.filter((p) => !classical(p.id) && (!only || only.includes(p.id)))

interface Done {
  entry: LibraryPiece
  result?: Balanced
  error?: string
}
const done: Done[] = []
let cursor = 0
const started = Date.now()
async function run(): Promise<void> {
  const worker = new Worker(new URL('./reorchestrate-worker.ts', import.meta.url))
  try {
    while (cursor < queue.length) {
      const entry = queue[cursor++]!
      const doc = parseMusicFile(readFileSync(join(library, `pieces/${entry.id}.gladmusic`)))
      const reply = await new Promise<{ result?: Balanced; error?: string }>((accept, reject) => {
        worker.once('message', accept)
        worker.once('error', reject)
        worker.postMessage({ id: entry.id, doc, target: true })
      })
      worker.removeAllListeners('error')
      done.push({ entry, ...reply })
      if (reply.error) console.error(`FAIL ${entry.id}: ${reply.error}`)
      else if (write) {
        const bytes = serialize(reply.result!.doc)
        writeFileSync(join(library, `pieces/${entry.id}.gladmusic`), bytes)
        entry.bytes = bytes.length
        entry.instruments = instrumentsOf(reply.result!.doc)
      }
      if (done.length % 25 === 0 || done.length === queue.length)
        console.log(
          `Rendered ${done.length}/${queue.length}; elapsed ${Math.round((Date.now() - started) / 1000)} s.`,
        )
    }
  } finally {
    await worker.terminate()
  }
}
await Promise.all(Array.from({ length: workers }, run))
const order = new Map(catalog.pieces.map((p, i) => [p.id, i]))
done.sort((a, b) => order.get(a.entry.id)! - order.get(b.entry.id)!)
const failures = done.filter((d) => d.error)

/** min, 5th percentile, median, 95th percentile, max and the 5–95 spread */
function spread(values: number[]) {
  const v = [...values].sort((a, b) => a - b)
  const at = (q: number) => v[Math.min(v.length - 1, Math.round(q * (v.length - 1)))]!
  return {
    min: v[0]!,
    p5: at(0.05),
    median: at(0.5),
    p95: at(0.95),
    max: v.at(-1)!,
    width: at(0.95) - at(0.05),
  }
}
const ok = done.filter((d) => d.result)
const side = (pick: (r: Balanced) => Metrics) => ({
  rms: spread(ok.map((d) => pick(d.result!).rmsDb)),
  peak: spread(ok.map((d) => pick(d.result!).peakDb)),
  gate: ok.filter((d) => {
    const m = pick(d.result!)
    return !(m.peakDb < -0.5 && m.rmsDb >= -20 && m.rmsDb <= -13)
  }).length,
})
const before = side((r) => r.before)
const after = side((r) => r.metrics)
const f = (n: number) => n.toFixed(2)
const row = (name: string, s: ReturnType<typeof spread>) =>
  `| ${name} | ${f(s.min)} | ${f(s.p5)} | ${f(s.median)} | ${f(s.p95)} | ${f(s.max)} | ${f(s.width)} |`
const table = [
  '| | min | 5 % | median | 95 % | max | 5–95 % spread |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  row('RMS before (dBFS)', before.rms),
  row('RMS after (dBFS)', after.rms),
  row('peak before (dBFS)', before.peak),
  row('peak after (dBFS)', after.peak),
]
console.log(table.join('\n'))
console.log(
  `Outside the gate: before ${before.gate}, after ${after.gate}; failures ${failures.length}.`,
)
for (const d of failures) console.error(`FAIL ${d.entry.id}: ${d.error}`)

if (write && !only) {
  const head = { ...catalog, pieces: [] }
  const catalogText = `${JSON.stringify(head).slice(0, -3)}[\n${catalog.pieces.map((p) => JSON.stringify(p)).join(',\n')}\n]}\n`
  writeFileSync(join(library, 'catalog.json'), catalogText)
  const delta = (d: Done) => {
    const g = d.result!.gains
    if (!g.length) return '—'
    const tracks = d.result!.doc.tracks.length
    return g.length === tracks && new Set(g.map((x) => x.db)).size === 1
      ? `all: ${g[0]!.db > 0 ? '+' : ''}${g[0]!.db}`
      : g.map((x) => `${x.track}: ${x.db}`).join('; ')
  }
  const lines = [
    '<!-- SPDX-License-Identifier: Apache-2.0 -->',
    '',
    '# Music library re-balance for the compressed master',
    '',
    'Re-balanced 2026-10-25 (owner decision of the same day) with `bun scripts/rebalance.ts --write`;',
    'rules in docs/spec/music-library.md → Re-balance for the compressed master. Each piece is',
    'rendered in full at 44,100 Hz with its master (the gentle compressor on) and moved by one',
    'common track gain to −16.5 dBFS RMS, capped by a −0.65 dBFS peak; gate: peak below',
    '−0.5 dBFS, RMS −20 to −13 dBFS. "Before" is the stored gains through the compressed master.',
    '',
    `${catalog.pieces.length} pieces; ${queue.length} re-balanced; ${catalog.pieces.length - queue.length} classical import(s) keep their own gain; ${failures.length} failures.`,
    `Outside the gate: ${before.gate} before, ${after.gate} after.`,
    '',
    ...table,
    '',
    ...(failures.length
      ? failures.map((d) => `- FAIL ${d.entry.id}: ${d.error}`)
      : ['Failures: none.']),
    '',
    '## Per-piece gain change',
    '',
    '| Piece | RMS before → after (dBFS) | Peak before → after (dBFS) | Track gain delta (dB) |',
    '| --- | ---: | ---: | ---: |',
    ...ok.map(
      (d) =>
        `| ${d.entry.id} | ${f(d.result!.before.rmsDb)} → ${f(d.result!.metrics.rmsDb)} | ${f(d.result!.before.peakDb)} → ${f(d.result!.metrics.peakDb)} | ${delta(d)} |`,
    ),
  ]
  writeFileSync(join(PACKAGE, 'REBALANCE.md'), `${lines.join('\n')}\n`)
}
if (failures.length) process.exitCode = 1
