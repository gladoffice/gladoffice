// SPDX-License-Identifier: Apache-2.0
/**
 * The Office round-trip harness (tools/roundtrip/README.md): runs real files through a
 * checkout's own open and save code, unedited and after small edits, in worker processes
 * with a time limit per file and a memory cap, and writes one JSON line per file and a
 * summary.
 *
 *   node tools/roundtrip/run.mjs --format docx|xlsx|pptx [--run <name>] [--repo <checkout>]
 *     [--sample <n> --seed <s>] [--jobs <n>] [--chunk <files>] [--file-ms <ms>]
 *     [--mem-mb <MB>] [--files <list>] [--dirs <dir,dir>] [--out <folder>] [--keep 1]
 *     [--random <n> --random-seed <s>]
 *     [--max-load <n>] [--min-free-gb <GB>] [--ignore-quiet 1]
 *
 * --random n also gives every file n sequences of random edits.
 * --keep 1 writes every save with problems to <run>/saved/ to look at.
 *
 * --repo is the checkout whose code is checked (default: this one); its workers run under
 * that checkout's own Vitest configs. Results go to ../tmp/roundtrip/<run>/ beside the
 * main checkout (or --out); a run started again with the same name resumes after the
 * files it has.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import {
  OFFICE_CORPUS,
  corpusFiles,
  mainCheckoutParent,
  xmllintAvailable,
} from '../corpus/corpus.mjs'
import { writeSummary } from './report.mjs'

const HERE = import.meta.dirname
/** The sources of the xlsx WebAssembly engine (packages/xlsx-wasm/rust/Cargo.toml). */
const ENGINE_SOURCES = [
  'apps/sheets/native',
  'packages/xlsx-wasm/rust',
  'packages/xlsx-wasm/vendor',
]
const OWN_REPO = resolve(HERE, '../..')

export const FORMATS = {
  docx: {
    worker: 'docs.worker',
    app: 'apps/docs',
    dirs: ['docx'],
    pattern: /\.(docx|docm|dotx|dotm)$/i,
  },
  xlsx: {
    worker: 'sheets.worker',
    app: 'apps/sheets',
    dirs: ['xlsx'],
    pattern: /\.(xlsx|xlsm|xltx|xltm)$/i,
  },
  pptx: {
    worker: 'slides.worker',
    app: 'packages/pptx-artboard',
    dirs: ['sources'],
    pattern: /\.(pptx|pptm|potx|potm)$/i,
  },
}

/** A seeded shuffle (mulberry32), so a sample names the same files on every machine. */
export function sample(files, n, seed) {
  let s = seed >>> 0
  const random = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const out = [...files]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out.slice(0, n).sort()
}

function parseArgs(argv) {
  const args = { jobs: 1, chunk: 100, fileMs: 300_000, memMb: 6144, seed: 1 }
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase())
    const value = argv[++i]
    args[key] = /^\d+$/.test(value) ? Number(value) : value
  }
  return args
}

function git(repo, ...cmd) {
  const r = spawnSync('git', ['-C', repo, ...cmd], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : ''
}

const BOM = String.fromCharCode(0xfeff)
export const readList = (text) =>
  (text.startsWith(BOM) ? text.slice(1) : text).split(/\r?\n/).filter(Boolean)

export const selectionOf = (files) =>
  createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 16)

/** The run.json key a resumed run differs in, if any: its results would mix. */
export function resumeConflict(previous, meta) {
  return ['sha', 'harness', 'format', 'selection'].find(
    (key) => previous?.[key] && previous[key] !== meta[key],
  )
}

/**
 * The checkout's WebAssembly engine build (git-ignored) and the newest mtime of its tracked
 * sources. The build carries no record of its sources, and a commit time says nothing about
 * when a checkout wrote the files; git gives every file a checkout or merge changes the
 * current time, so a source newer than the build means the build is older than it.
 */
export function engineBuild(repo) {
  const wasm = join(repo, 'packages/xlsx-wasm/generated/gladoffice_xlsx_wasm_bg.wasm')
  const built = existsSync(wasm) ? statSync(wasm).mtimeMs : 0
  let changed = 0
  for (const file of git(repo, 'ls-files', '-z', '--', ...ENGINE_SOURCES).split('\0'))
    if (file && existsSync(join(repo, file)))
      changed = Math.max(changed, statSync(join(repo, file)).mtimeMs)
  return { wasm, built, changed }
}

/** Results recorded so far, by file. */
function readResults(out) {
  const done = new Map()
  for (const name of readdirSync(out)) {
    if (!/^results(\.\d+)?\.jsonl$/.test(name)) continue
    for (const line of readFileSync(join(out, name), 'utf8').split('\n')) {
      if (!line) continue
      try {
        const record = JSON.parse(line)
        done.set(record.file, record)
      } catch {
        // a line cut short by a killed worker
      }
    }
  }
  return done
}

function memAvailableGb() {
  try {
    const kb = Number(/MemAvailable:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))?.[1])
    return kb / 1024 / 1024
  } catch {
    return Infinity
  }
}

/** Resident memory of a process and its descendants, in MB (0 where /proc is missing). */
function treeRssMb(pid) {
  let total = 0
  const visit = (p) => {
    try {
      total += Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${p}/status`, 'utf8'))?.[1] ?? 0)
      for (const task of readdirSync(`/proc/${p}/task`))
        for (const child of readFileSync(`/proc/${p}/task/${task}/children`, 'utf8')
          .split(' ')
          .filter(Boolean))
          visit(child)
    } catch {
      // gone, or no /proc
    }
  }
  visit(pid)
  return total / 1024
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Waits while the machine is busy: the owner's quiet flag, load, free memory. */
async function waitForRoom(args) {
  const quiet = join(mainCheckoutParent(), 'tmp', 'quiet.flag')
  for (;;) {
    const busy =
      (!args.ignoreQuiet && existsSync(quiet)) ||
      loadavg()[0] >= (args.maxLoad ?? 25) ||
      memAvailableGb() < (args.minFreeGb ?? 15)
    if (!busy) return
    await sleep(15_000)
  }
}

/** Kills a worker and everything it started (Windows has no process groups). */
function killTree(pid) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
    return
  }
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {
    // already gone
  }
}

const children = new Set()
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    for (const pid of children) killTree(pid)
    process.exit(130)
  })

/** Runs one worker over `files`; resolves with the files it did not finish. */
function runWorker(args, spec, out, job, files) {
  const list = join(out, `list.${job}.txt`)
  const progress = join(out, `progress.${job}.txt`)
  writeFileSync(list, `${files.join('\n')}\n`)
  writeFileSync(progress, '')
  const tmp = join(out, 'tmp')
  mkdirSync(tmp, { recursive: true })
  const vitest = [
    process.execPath,
    join(OWN_REPO, 'node_modules/vitest/vitest.mjs'),
    'run',
    '--config',
    join(HERE, 'workers/vitest.config.mjs'),
    '--dir',
    join(HERE, 'workers'),
    spec.worker,
    '--maxWorkers=1',
    '--reporter=dot',
  ]
  const [command, ...commandArgs] =
    process.platform === 'win32' ? vitest : ['nice', '-n', '10', ...vitest]
  const child = spawn(command, commandArgs, {
    cwd: join(args.repo, spec.app),
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      // the workers import by `${RT_REPO}/…`: a module id Vite reads on Windows too
      RT_REPO: args.repo.replaceAll('\\', '/'),
      RT_APP: spec.app,
      RT_LIST: list,
      RT_OUT: join(out, `results.${job}.jsonl`),
      RT_PROGRESS: progress,
      TMPDIR: tmp,
      RT_RANDOM: String(args.random ?? 0),
      RT_SEED: String(args.randomSeed ?? 1),
      NODE_OPTIONS: `--max-old-space-size=${args.memMb} --expose-gc`,
      ...(args.keep ? { RT_KEEP: join(out, 'saved') } : {}),
    },
  })
  children.add(child.pid)
  let tail = ''
  const keep = (data) => {
    tail = (tail + data).slice(-4000)
  }
  child.stdout.on('data', keep)
  child.stderr.on('data', keep)
  let killed = null
  let current = null
  let since = Date.now()
  const watch = setInterval(() => {
    const lines = readFileSync(progress, 'utf8').split('\n').filter(Boolean)
    const now = lines.at(-1) ?? null
    if (now !== current) {
      current = now
      since = Date.now()
    }
    if (current && Date.now() - since > args.fileMs) killed = 'timeout'
    else if (treeRssMb(child.pid) > args.memMb * 1.5) killed = 'oom'
    if (killed) killTree(child.pid)
  }, 2000)
  return new Promise((resolveRun) => {
    child.on('exit', (code) => {
      clearInterval(watch)
      children.delete(child.pid)
      const done = readResults(out)
      const started = readFileSync(progress, 'utf8').split('\n').filter(Boolean)
      const last = started.at(-1)
      if (last && !done.has(last)) {
        const status =
          killed ?? (/heap out of memory|ERR_WORKER_OUT_OF_MEMORY/.test(tail) ? 'oom' : 'crash')
        appendFileSync(
          join(out, `results.${job}.jsonl`),
          `${JSON.stringify({
            file: last,
            format: args.format,
            ms: Date.now() - since,
            status,
            error: status === 'crash' ? `worker exited with ${code}: ${tail.slice(-400)}` : status,
          })}\n`,
        )
      }
      const after = readResults(out)
      resolveRun({ rest: files.filter((f) => !after.has(f)), started: started.length, tail })
    })
  })
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const spec = FORMATS[args.format]
  if (!spec) {
    console.error(
      `usage: node tools/roundtrip/run.mjs --format <${Object.keys(FORMATS).join('|')}>`,
    )
    process.exit(2)
  }
  args.repo = resolve(args.repo ?? OWN_REPO)
  const corpus = join(mainCheckoutParent(), OFFICE_CORPUS)
  const dirs = args.dirs ? String(args.dirs).split(',') : spec.dirs.map((d) => join(corpus, d))
  // the workers run in the app's folder: every path against the caller's
  let files = (
    args.files ? readList(readFileSync(args.files, 'utf8')) : corpusFiles(spec.pattern, dirs)
  ).map((file) => resolve(file))
  if (args.sample) files = sample(files, args.sample, args.seed)
  const run =
    args.run ?? `${args.format}-${new Date().toISOString().slice(0, 16).replace(/:/g, '')}`
  const out = args.out ? resolve(args.out) : join(mainCheckoutParent(), 'tmp', 'roundtrip', run)
  mkdirSync(out, { recursive: true })
  const meta = {
    format: args.format,
    repo: args.repo,
    branch: git(args.repo, 'rev-parse', '--abbrev-ref', 'HEAD'),
    sha: git(args.repo, 'rev-parse', 'HEAD'),
    dirty: git(args.repo, 'status', '--porcelain', '--untracked-files=no') !== '',
    harness: git(OWN_REPO, 'rev-parse', 'HEAD'),
    // without xmllint the well-formedness checks pass silently (README: xmllint)
    xmllint: xmllintAvailable(),
    files: files.length,
    selection: selectionOf(files),
    sample: args.sample ?? null,
    seed: args.sample ? args.seed : null,
    started: new Date().toISOString(),
  }
  if (!meta.xmllint)
    console.warn('no xmllint on PATH: changed parts are not checked for well-formedness')
  if (args.format === 'xlsx') {
    const { wasm, built, changed } = engineBuild(args.repo)
    meta.wasmBuilt = built ? new Date(built).toISOString() : null
    meta.engineChanged = new Date(changed).toISOString()
    if (built < changed) {
      console.error(
        `${wasm} is older than the engine sources (${meta.engineChanged}): run \`bun run --filter @gladoffice/xlsx-wasm build\` in ${args.repo}`,
      )
      process.exit(1)
    }
  }
  const metaFile = join(out, 'run.json')
  const previous = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) : null
  const conflict = resumeConflict(previous, meta)
  if (conflict) {
    console.error(
      `run ${run} was started with ${conflict} ${previous[conflict]}, now ${meta[conflict]}: start a new --run`,
    )
    process.exit(1)
  }
  writeFileSync(
    metaFile,
    JSON.stringify({ ...previous, ...meta, started: previous?.started ?? meta.started }, null, 2),
  )
  const have = readResults(out)
  const queue = []
  const todo = files.filter((f) => !have.has(f))
  for (let i = 0; i < todo.length; i += args.chunk) queue.push(todo.slice(i, i + args.chunk))
  console.log(
    `${run}: ${files.length} files, ${todo.length} to run, ${meta.branch} ${meta.sha.slice(0, 10)}`,
  )
  const begin = Date.now()
  let failedStarts = 0
  const timer = setInterval(() => {
    const n = readResults(out).size
    const rate = (n - have.size) / ((Date.now() - begin) / 1000)
    const eta = rate > 0 ? Math.round((files.length - n) / rate / 60) : '?'
    console.log(`${run}: ${n}/${files.length} (${rate.toFixed(2)} files/s, ~${eta} min left)`)
  }, 60_000)
  let next = 0
  const lane = async (job) => {
    while (next < queue.length) {
      const chunk = queue[next++]
      await waitForRoom(args)
      let rest = chunk
      while (rest.length) {
        const result = await runWorker(args, spec, out, job, rest)
        if (result.started === 0) {
          if (++failedStarts >= 3) {
            console.error(`the worker does not start:\n${result.tail}`)
            process.exit(1)
          }
        } else failedStarts = 0
        rest = result.rest
      }
    }
  }
  await Promise.all(Array.from({ length: args.jobs }, (_, job) => lane(job)))
  clearInterval(timer)
  const finished = new Date().toISOString()
  const wallMs = Date.now() - begin + (previous?.wallMs ?? 0)
  writeFileSync(
    metaFile,
    JSON.stringify(
      { ...JSON.parse(readFileSync(metaFile, 'utf8')), finished, wallMs, jobs: args.jobs },
      null,
      2,
    ),
  )
  const summary = writeSummary(out, files)
  console.log(`${run}: done in ${Math.round(wallMs / 60000)} min; ${summary.markdown}`)
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) await main()
