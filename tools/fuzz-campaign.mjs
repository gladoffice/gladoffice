#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The fuzzing campaign (docs/spec/quality.md, Fuzz campaign): ordinary fixtures with small
 * damages, opened with the parsers the app uses, saved and opened again, until the time is up.
 *
 *   node tools/fuzz-campaign.mjs [--kinds docx,pdf] [--minutes 5] [--seed 1] [--jobs 2]
 *                                [--timeout 30] [--rss 2048] [--out folder] [--keep 40]
 *   node tools/fuzz-campaign.mjs --kinds pdf --seed 1 --case 123 --out folder
 *
 * Case n of a seed and a kind is always the same file. A refusal is no fault; a crash, a hang,
 * memory without bound, an exception outside the open call and a copy that differs from what
 * was opened are, each confirmed in a fresh process. One file of each distinct fault is kept
 * in <out>/faults, up to --keep opened Office files a kind in <out>/opened for
 * tools/roundtrip. Exit code 1 when there is a fault.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { bundleHarness, hash, makeGeneratedSeeds, REPO, rng, rssOf } from './fuzz-smoke/harness.mjs'
import { mutate } from './fuzz-smoke/mutate.mjs'

const { values } = parseArgs({
  options: {
    kinds: { type: 'string' },
    minutes: { type: 'string', default: '5' },
    seed: { type: 'string', default: '1' },
    jobs: { type: 'string', default: '2' },
    timeout: { type: 'string', default: '30' },
    rss: { type: 'string', default: '2048' },
    out: { type: 'string', default: 'fuzz-campaign' },
    keep: { type: 'string', default: '40' },
    case: { type: 'string' },
  },
})

const WORK = join(REPO, 'node_modules', '.cache', 'gladoffice-fuzz-campaign')
const OUT = resolve(values.out)
/** a limit that is no number would open nothing and pass, or never end */
const number = (name, above = 0) => {
  const value = Number(values[name])
  if (values[name].trim() && value > above) return value
  throw new Error(`--${name} ${values[name]} is not a number above ${above}`)
}
const SEED = number('seed', -1)
const MINUTES = number('minutes')
const JOBS = number('jobs')
const KEEP = number('keep', -1)
const TIMEOUT_MS = number('timeout') * 1000
const RSS_LIMIT = number('rss') * 2 ** 20
const CASE = values.case === undefined ? undefined : number('case', -1)
const folder = (path, pattern) =>
  readdirSync(join(REPO, path))
    .filter((name) => pattern.test(name))
    .sort()
    .map((name) => `${path}/${name}`)

/** ordinary files of every feature the readers know */
const SEEDS = {
  docx: [...folder('fixtures/docs', /docx$/), ...folder('fixtures/generated', /docx$/)],
  xlsx: [...folder('fixtures/sheets', /xlsx$/), ...folder('apps/sheets/fixtures', /xls[xm]$/)],
  pptx: [
    ...folder('fixtures/slides', /pptx$/),
    ...folder('packages/pptx-engine/tests/fixtures', /pptx$/),
  ],
  pdf: [
    ...folder('apps/pdf/tests/fixtures/stirling', /^(?!encrypted).*pdf$/),
    'e2e/fixtures/conversion-matrix/matrix.pdf',
    'e2e/web/fixtures/pdf/form-scripts.pdf',
  ],
  glad: ['@seed.glad', 'e2e/web/fixtures/glad/photo.glad'],
  svg: [
    'e2e/fixtures/conversion-matrix/viewers/drawing.svg',
    'tools/svg-assets/tests/fixtures/people-goblin-scout-shaded-game.svg',
  ],
  music: ['fixtures/music/morning-light.gladmusic'],
  midi: ['@seed.mid', 'e2e/fixtures/conversion-matrix/matrix.mid'],
  musicxml: [
    'packages/music-core/tests/fixtures/musicxml/events.musicxml',
    'packages/music-core/tests/fixtures/musicxml/openscore/lc6019054.mxl',
  ],
  epub: ['e2e/fixtures/conversion-matrix/matrix.epub'],
  archive: [
    '@seed.zip',
    'e2e/fixtures/conversion-matrix/matrix.tar',
    'packages/viewer-archive/tests/fixtures/lzma2.7z',
  ],
  csv: ['@seed.csv', 'e2e/fixtures/conversion-matrix/matrix.csv'],
}
const OFFICE = new Set(['docx', 'xlsx', 'pptx'])
const kinds = values.kinds ? values.kinds.split(',') : Object.keys(SEEDS)
for (const kind of kinds) if (!SEEDS[kind]) throw new Error(`unknown kind ${kind}`)

rmSync(WORK, { recursive: true, force: true })
for (const path of [
  join(WORK, 'cases'),
  join(WORK, 'tmp'),
  join(OUT, 'faults'),
  join(OUT, 'opened'),
])
  mkdirSync(path, { recursive: true })
const harness = await bundleHarness(WORK)
await makeGeneratedSeeds(harness, WORK)

function makeCase(kind, n) {
  const random = rng(hash(`${SEED}:${kind}:${n}`))
  const seed = SEEDS[kind][Math.floor(random() * SEEDS[kind].length)]
  const path = seed.startsWith('@') ? join(WORK, seed.slice(1)) : join(REPO, seed)
  const bytes = mutate(path, new Uint8Array(readFileSync(path)), random)
  const file = join(WORK, 'cases', `${kind}-${SEED}-${n}-${basename(path)}`)
  writeFileSync(file, bytes)
  return { kind, n, seed, file }
}

/** @typedef {import('node:child_process').ChildProcessWithoutNullStreams & { answer?: ((result: any) => void) | null }} Child */

/** A process that opens one file after another; a new one after a fault or many files. */
class Opener {
  /** @type {Child | null} */
  #child = null
  #opened = 0
  async run(job, fresh = false) {
    if (fresh || this.#opened > 200) this.stop()
    this.#child ??= this.#start()
    this.#opened++
    const child = this.#child
    const started = Date.now()
    const answer = await new Promise((done) => {
      const finish = (result) => {
        clearInterval(watch)
        child.answer = null
        done(result)
      }
      const watch = setInterval(() => {
        const rss = rssOf(child.pid)
        if (rss > RSS_LIMIT) finish({ outcome: 'memory', detail: `over ${values.rss} MiB` })
        else if (Date.now() - started > TIMEOUT_MS)
          finish({ outcome: 'hang', detail: `over ${values.timeout} s` })
      }, 200)
      child.answer = finish
      child.stdin.write(`${JSON.stringify({ kind: job.kind, file: job.file })}\n`)
    })
    if (FAULTS.has(answer.outcome)) this.stop()
    return { ...answer, ms: Date.now() - started }
  }
  #start() {
    // an opener killed at work leaves its folders: here the next run takes them away
    const tmp = join(WORK, 'tmp')
    /** @type {Child} */
    const child = spawn(process.execPath, ['--max-old-space-size=3072', harness, 'serve'], {
      env: { ...process.env, FUZZ_REPO: REPO, TMPDIR: tmp, TEMP: tmp, TMP: tmp },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let errors = ''
    child.stderr.on('data', (d) => (errors = (errors + d).slice(-2000)))
    child.stdin.on('error', () => {})
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (line.startsWith('{"outcome"')) child.answer?.(JSON.parse(line))
    })
    child.on('close', (code, signal) => {
      // one that ended between two files would let the next wait for its whole time
      if (this.#child === child) this.stop()
      const memory = /heap out of memory|Allocation failed/i.test(errors)
      child.answer?.({
        outcome: memory ? 'memory' : 'crash',
        detail: `exit ${code ?? signal}: ${errors.trim().split('\n').slice(-3).join(' | ')}`,
      })
    })
    return child
  }
  stop() {
    this.#child?.kill('SIGKILL')
    this.#child = null
    this.#opened = 0
  }
}

const FAULTS = new Set([
  'hang',
  'memory',
  'crash',
  'uncaught',
  'non-error',
  'stack',
  'differs',
  'outside',
])
const counts = {}
const faults = new Map()
const kept = {}
let next = 0

/** Every fixture opens undamaged: an opener that no longer runs would refuse all and find nothing. */
async function checkSeeds() {
  const opener = new Opener()
  const refused = []
  for (const kind of kinds)
    for (const seed of SEEDS[kind]) {
      const file = seed.startsWith('@') ? join(WORK, seed.slice(1)) : join(REPO, seed)
      const { outcome, detail } = await opener.run({ kind, file })
      if (outcome !== 'ok') refused.push(`${seed}: ${outcome} ${detail}`)
    }
  opener.stop()
  if (refused.length) throw new Error(`do not open undamaged:\n${refused.join('\n')}`)
}

async function work() {
  const opener = new Opener()
  while (CASE === undefined ? Date.now() < until : next < 1) {
    const at = next++
    const job =
      CASE === undefined
        ? makeCase(kinds[at % kinds.length], Math.floor(at / kinds.length))
        : makeCase(kinds[0], CASE)
    let result = await opener.run(job)
    const count = (counts[job.kind] ??= {})
    // a process that has opened many files, or a busy machine, is no fault of this one
    if (FAULTS.has(result.outcome)) {
      const first = result
      result = await opener.run(job, true)
      if (!FAULTS.has(result.outcome)) {
        count.unconfirmed = (count.unconfirmed ?? 0) + 1
        console.log(`not again: ${job.kind} case ${job.n}: ${first.outcome} ${first.detail}`)
      }
    }
    count[result.outcome] = (count[result.outcome] ?? 0) + 1
    if (CASE !== undefined) console.log(result)
    if (FAULTS.has(result.outcome)) {
      const key = `${job.kind} ${result.outcome} ${String(result.detail).replace(/\d+/g, '#').slice(0, 120)}`
      const known = faults.get(key)
      if (known) known.times++
      else {
        const file = join(OUT, 'faults', basename(job.file))
        writeFileSync(file, readFileSync(job.file))
        faults.set(key, { times: 1, ...job, file, ...result })
        writeReport()
        console.log(
          `FAULT ${job.kind} case ${job.n} (${job.seed}): ${result.outcome} ${result.detail}`,
        )
      }
    } else if (result.outcome === 'ok' && OFFICE.has(job.kind)) {
      kept[job.kind] = (kept[job.kind] ?? 0) + 1
      if (kept[job.kind] <= KEEP)
        writeFileSync(join(OUT, 'opened', basename(job.file)), readFileSync(job.file))
    }
    if (CASE === undefined) rmSync(job.file)
  }
  opener.stop()
}

/** At each new fault too, as a run may be stopped; one case leaves its campaign's report alone. */
function writeReport() {
  if (CASE !== undefined) return
  const report = { seed: SEED, minutes: MINUTES, counts, faults: [...faults.values()] }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2))
}

if (CASE === undefined) await checkSeeds()
const until = Date.now() + MINUTES * 60_000
await Promise.all(Array.from({ length: CASE === undefined ? Math.ceil(JOBS) : 1 }, work))
writeReport()
for (const [kind, count] of Object.entries(counts))
  console.log(
    `${kind.padEnd(9)} ${Object.entries(count)
      .map((c) => c.join(' '))
      .join(', ')}`,
  )
console.log(`seed ${SEED}: ${next} files, ${faults.size} distinct faults`)
process.exit(faults.size ? 1 : 0)
