// SPDX-License-Identifier: Apache-2.0
// Keeps the repository small (docs/spec/architecture.md, Large files outside git, Growth):
// fails when the commits since the base add more than 3 MB, or one new file over 1 MB. A
// commit trailer `Repo-growth: <MB> <reason>` raises both limits for its change.
// Diff-based like the other checks: --base <ref>, else FORMAT_BASE_REF, else `next` (or `main`).
import { spawn, spawnSync } from 'node:child_process'
import { FOLDERS, readLock } from './packs/packs-lib.mjs'
import { snapshotOf } from './packs/snapshots.mjs'

const TOTAL = 3
const NEW_FILE = 1
const MB = 1e6

function git(args, input) {
  const result = spawnSync('git', args, { input, encoding: 'utf8', maxBuffer: 1 << 30 })
  if (result.status !== 0) throw new Error(`git ${args[0]}: ${result.error ?? result.stderr}`)
  return result.stdout
}
const resolves = (ref) =>
  spawnSync('git', ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`])
    .status === 0

const args = process.argv.slice(2)
let base = process.env.FORMAT_BASE_REF || ''
if (args[0] === '--base') {
  args.shift()
  base = args.shift() || ''
}
if (args.length) {
  console.error(`Unexpected argument: ${args[0]}`)
  process.exit(2)
}
base ||= ['next', 'main'].find(resolves) ?? ''
if (!base || !resolves(base)) {
  console.log(`Repository growth not checked: no base ${base}.`)
  process.exit(0)
}
const range = `${base}..HEAD`

const lock = readLock(process.cwd())
const pdfPinned = Object.keys(lock.files ?? {}).some((file) => file.startsWith(FOLDERS.pdf))
/** data that leaves git with its pin, and is replaced in git until then */
const stillInGit = (path) => {
  const group = snapshotOf(path)
  return group ? !lock.snapshots?.[group] : !pdfPinned && `${path}/`.startsWith(FOLDERS.pdf)
}

/** `[hash, path]` of what a push of the range sends; a hash with `-` is one the base has */
const objects = git(['rev-list', '--objects-edge', range])
  .split('\n')
  .filter(Boolean)
  .map((line) => [line.split(' ', 1)[0], line.slice(line.indexOf(' ') + 1 || line.length)])
  .filter(([, path]) => !stillInGit(path))

// The `-` objects make it a thin pack: a file's new version counts as its delta, as in a push.
// (`--thin` itself would make git list the objects again, without the filter.)
const pack = spawn('git', ['pack-objects', '--stdout', '--delta-base-offset', '-q'], {
  stdio: ['pipe', 'pipe', 'inherit'],
})
pack.stdin.end(objects.map((object) => object.join(' ').trim()).join('\n') + '\n')
let total = 0
for await (const chunk of pack.stdout) total += chunk.length
if (pack.exitCode ?? (await new Promise((done) => pack.on('close', done))))
  throw new Error('git pack-objects failed')

const inBase = new Set(git(['ls-tree', '-r', '-z', '--name-only', base]).split('\0'))
const added = objects.filter(([hash, path]) => path && !hash.startsWith('-') && !inBase.has(path))
const large = git(
  ['cat-file', '--batch-check=%(objecttype) %(objectsize:disk)'],
  added.map(([hash]) => `${hash}\n`).join(''),
)
  .split('\n')
  .flatMap((line, i) => {
    const [type, size] = line.split(' ')
    return type === 'blob' ? [{ path: added[i][1], mb: Number(size) / MB }] : []
  })

const allowed = git(['log', '--format=%(trailers:key=Repo-growth,valueonly)', range])
  .split('\n')
  .reduce((sum, line) => sum + Number(/^(\d+(?:\.\d+)?)\s+\S/.exec(line)?.[1] ?? 0), 0)
const problems = large
  .filter(({ mb }) => mb > Math.max(NEW_FILE, allowed))
  .map(({ path, mb }) => `${path}: a new file of ${mb.toFixed(1)} MB (limit ${NEW_FILE} MB)`)
if (total / MB > Math.max(TOTAL, allowed))
  problems.push(`${range} adds ${(total / MB).toFixed(1)} MB, packed (limit ${TOTAL} MB)`)

if (problems.length) {
  console.error('The repository grows too much (docs/spec/architecture.md, Growth):')
  for (const problem of problems.slice(0, 50)) console.error(`  ${problem}`)
  console.error(
    'Put data in release packs (`bun run assets:pack`). Deleting a file in a later commit does not help: squash the commits. For a deliberate exception add the trailer `Repo-growth: <MB> <reason>` to a commit message.',
  )
  process.exit(1)
}
console.log(`Repository growth check passed (${(total / MB).toFixed(2)} MB since ${base}).`)
