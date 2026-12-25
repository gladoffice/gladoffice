// SPDX-License-Identifier: Apache-2.0
// The engines' upstream history (UPSTREAM.md): vendor commits, an update as a git merge,
// and the check that our distance from upstream does not grow unlisted.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  check,
  distance,
  init,
  lost,
  uncalled,
  update,
  vendorCommit,
  vendorText,
} from '../upstream.mjs'
import { check as licenceProblems } from '../check-licence-headers.mjs'

const HEADER = '// SPDX-License-Identifier: Apache-2.0\n// Modified by GladOffice.\n'
const FILE = 'packages/zip-gate/src/a.ts'
const lines = (...changed) => {
  const all = Array.from({ length: 30 }, (_, i) => `export const v${i} = ${i}`)
  for (const [i, text] of changed) all[i] = text
  return `${all.join('\n')}\n`
}

/** a repository whose `up` branch is upstream and whose `main` is ours, cloned without history */
function repo(t) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-upstream-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'up')
  // git on Windows checks text out with CRLF unless told otherwise
  git('config', 'core.autocrlf', 'false')
  git('config', 'user.name', 'T')
  git('config', 'user.email', 't@example.com')
  const write = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    }
  }
  const commit = (files) => {
    write(files)
    git('add', '-A')
    git('commit', '-q', '-m', 'files')
    return git('rev-parse', 'HEAD')
  }
  return { root, git, write, commit, read: (path) => readFileSync(join(root, path), 'utf8') }
}

/** upstream at two commits, and ours: the first one with a change on line 3 */
function updated(t, ours = lines([3, 'export const v3 = "ours"'])) {
  const r = repo(t)
  const first = r.commit({ [FILE]: lines(), 'packages/other/x.ts': 'not an engine\n' })
  const second = r.commit({
    [FILE]: lines([20, 'export const v20 = "upstream"']),
    'packages/zip-gate/src/b.ts': "import { x } from '@genoffice/x'\n",
    'packages/zip-gate/src/c.ts': 'export {}\n',
  })
  r.git('update-ref', 'refs/remotes/upstream/main', second)
  r.git('checkout', '-q', '--orphan', 'main')
  r.git('rm', '-rfq', '.')
  r.commit({ 'README.md': 'ours\n', [FILE]: HEADER + ours })
  init(r.root, 'zip-gate', first)
  return { ...r, first, second }
}

test('the rules rename the scope, and give the file the notice a changed file needs', () => {
  assert.equal(
    vendorText('zip-gate', FILE, "import { x } from '@genoffice/x'\n"),
    `${HEADER}import { x } from '@gladoffice/x'\n`,
  )
  assert.equal(vendorText('zip-gate', FILE, 'export {}\n'), 'export {}\n')
  assert.equal(
    vendorText('docx-engine', 'packages/docx-engine/tests/fixtures/x.py', "'@genoffice/x'\n"),
    "'@gladoffice/x'\n",
  )
  assert.equal(
    vendorText(
      'docx-engine',
      'packages/docx-engine/tools/x.mjs',
      "#!/usr/bin/env node\n'@genoffice/x'\n",
    ),
    `#!/usr/bin/env node\n${HEADER}'@gladoffice/x'\n`,
  )
})

test('an engine that runs in the browser imports the Buffer it uses', () => {
  const source = "export const b = Buffer.from('x')\n"
  const path = 'packages/pptx-engine/src/a.ts'
  assert.equal(
    vendorText('pptx-engine', path, source),
    `${HEADER}import { Buffer } from 'buffer'\n${source}`,
  )
  assert.equal(vendorText('docx-engine', 'packages/docx-engine/src/a.ts', source), source)
  assert.equal(vendorText('pptx-engine', 'packages/pptx-engine/tests/a.ts', source), source)
})

test('an engine with an entry of ours is entered through it, and the imports ours stands in for lead to ours', () => {
  const manifest =
    '{\n  "exports": {\n    ".": "./src/index.ts"\n  },\n  "dependencies": {\n    "@genoffice/docx-engine": "*",\n    "fflate": "1"\n  }\n}\n'
  const render = JSON.parse(
    vendorText('pptx-render', 'packages/pptx-render/package.json', manifest),
  )
  assert.equal(render.exports['.'], './src/glad/index.ts')
  assert.equal(render.dependencies.buffer, '^6.0.3')
  const ops = JSON.parse(vendorText('pptx-ops', 'packages/pptx-ops/package.json', manifest))
  assert.equal(ops.exports['.'], './src/index.ts')
  assert.equal(ops.dependencies['@gladoffice/math-latex'], '*')
  assert.equal(
    vendorText(
      'pptx-ops',
      'packages/pptx-ops/tsconfig.json',
      '["../pptx-engine/src/index.ts", "../docx-engine/src/index.ts"]\n',
    ),
    '["../pptx-engine/src/glad/index.ts", "../docx-engine/src/index.ts"]\n',
  )
  for (const [engine, path, theirs, ours] of [
    ['pptx-engine', 'src/zip.ts', 'node:zlib', './glad/node-zlib'],
    ['pptx-render', 'src/build-slide.ts', './build-chart', './glad/chart'],
    ['pptx-ops', 'src/ops/equation-ops.ts', '@genoffice/docx-engine/math', '../glad/math'],
  ])
    assert.equal(
      vendorText(engine, `packages/${engine}/${path}`, `import x from '${theirs}'\n`),
      `${HEADER}import x from '${ours}'\n`,
    )
})

test("names that end up in people's files are ours", () => {
  assert.equal(
    vendorText(
      'pptx-engine',
      'packages/pptx-engine/src/a.ts',
      "const A = 'urn:genoffice/officeart'\nconst B = 'http://genspark.ai/office/drawing/2026/main'\n",
    ),
    `${HEADER}const A = 'urn:gladoffice/officeart'\nconst B = 'urn:gladoffice/drawing/original-picture'\n`,
  )
})

test('an engine runs its tests with one temp folder that is removed after them', () => {
  assert.equal(
    vendorText('zip-gate', 'packages/zip-gate/vitest.config.ts', 'x({\n  test: {\n    a: 1,\n'),
    `${HEADER}x({\n  test: {\n    globalSetup: ['../../tools/vitest-temp.mjs'],\n    a: 1,\n`,
  )
})

test('a manifest gets our toolchain and the notice, and nothing else', () => {
  const manifest =
    '{\n  "name": "@genoffice/zip-gate",\n  "files": ["src"],\n  "scripts": {\n    "typecheck": "tsc --noEmit"\n  },\n' +
    '  "devDependencies": {\n    "typescript": "^5.9.3"\n  }\n}\n'
  const text = vendorText('zip-gate', 'packages/zip-gate/package.json', manifest)
  const parsed = JSON.parse(text)
  assert.equal(parsed.name, '@gladoffice/zip-gate')
  assert.equal(parsed.scripts.typecheck, 'node ../../tools/tsgo.mjs --noEmit')
  assert.equal(parsed.devDependencies.typescript, '~6.0.3')
  assert.match(parsed.gladofficeNotice, /Modified by GladOffice\./)
  assert.match(text, /"files": \["src"\]/)
})

test('the first vendor commit changes no file and is an ancestor afterwards', (t) => {
  const { root, git, read, first } = updated(t)
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(read(FILE), HEADER + lines([3, 'export const v3 = "ours"']))
  const vendor = vendorCommit(root, 'zip-gate')
  assert.equal(vendor.upstream, first)
  assert.equal(git('ls-tree', '-r', '--name-only', vendor.commit), FILE)
  git('merge-base', '--is-ancestor', vendor.commit, 'HEAD')
  assert.throws(() => init(root, 'zip-gate', first), /has a vendor commit already/)
})

test('an update keeps both sides where they do not meet, and records the new commit', (t) => {
  const { root, git, read, second } = updated(t)
  const result = update(root, 'zip-gate', second)
  assert.deepEqual(result.conflicts, [])
  git('commit', '-q', '--no-edit')
  assert.equal(
    read(FILE),
    HEADER + lines([3, 'export const v3 = "ours"'], [20, 'export const v20 = "upstream"']),
  )
  assert.match(read('packages/zip-gate/src/b.ts'), /@gladoffice\/x/)
  assert.equal(vendorCommit(root, 'zip-gate').upstream, second)
  assert.equal(read('README.md'), 'ours\n')
})

test('an update counts the places where both sides changed the same lines', (t) => {
  const { root, second } = updated(t, lines([20, 'export const v20 = "ours"']))
  assert.deepEqual(update(root, 'zip-gate', second).conflicts, [{ path: FILE, places: 1 }])
})

test('an update refuses a worktree with changes, and a commit it does not have', (t) => {
  const { root, write, second, git } = updated(t)
  assert.throws(() => update(root, 'zip-gate', 'f'.repeat(40)), /git fetch upstream/)
  write({ [FILE]: 'changed\n' })
  assert.throws(() => update(root, 'zip-gate', second), /uncommitted changes/)
  git('checkout', '-q', '.')
  assert.throws(() => update(root, 'no-engine', second), /not an engine package/)
})

test('an update refuses our own commits, and one that is not newer', (t) => {
  const { root, git, first, second } = updated(t)
  assert.throws(() => update(root, 'zip-gate', 'HEAD'), /not on upstream\/main/)
  assert.throws(() => update(root, 'zip-gate', first), /not newer/)
  update(root, 'zip-gate', second)
  git('commit', '-q', '--no-edit')
  assert.throws(() => update(root, 'zip-gate', first), /not newer/)
  assert.throws(() => update(root, 'zip-gate', second), /not newer/)
  assert.equal(git('status', '--porcelain'), '')
})

test('the last commit again brings what a new rule changes', (t) => {
  const { root, git, read, second } = updated(t)
  update(root, 'zip-gate', second)
  git('commit', '-q', '--no-edit')
  // a vendor commit of the same upstream commit, as an older rule wrote it
  const file = 'packages/zip-gate/src/c.ts'
  const old = `${git('rev-parse', 'HEAD^2')}`
  git('checkout', '-q', '--detach', old)
  git('rm', '-q', file)
  git('commit', '-q', '-m', `v\n\nUpstream-Engine: zip-gate\nUpstream-Commit: ${second}`)
  const older = git('rev-parse', 'HEAD')
  git('checkout', '-q', 'main')
  git('merge', '-q', '-m', 'older rule', older)
  assert.throws(() => read(file))
  assert.deepEqual(update(root, 'zip-gate', second).conflicts, [])
  assert.equal(read(file), 'export {}\n')
})

test('a squash that carries the trailers is not taken for a vendor commit', (t) => {
  const { root, git, first, second } = updated(t)
  const before = git('rev-parse', 'HEAD')
  update(root, 'zip-gate', second)
  git('commit', '-q', '--no-edit')
  const trailers = `Upstream-Engine: zip-gate\nUpstream-Commit: ${second}`
  const tree = git('rev-parse', 'HEAD^{tree}')
  git('reset', '-q', '--hard', git('commit-tree', tree, '-p', before, '-m', `x\n\n${trailers}`))
  assert.equal(vendorCommit(root, 'zip-gate').upstream, first)
  // the way back: the same update again, onto the text that has it already
  assert.deepEqual(update(root, 'zip-gate', second).conflicts, [])
  git('commit', '-q', '--no-edit')
  assert.equal(vendorCommit(root, 'zip-gate').upstream, second)
})

test('the Rust engine lives under the Sheets app, and nothing beside it is taken for it', (t) => {
  const r = repo(t)
  const folder = 'apps/sheets/native/xlsx-engine/'
  const first = r.commit({
    [`${folder}src/lib.rs`]: lines(),
    'apps/sheets/native/win-clipboard-helper/src/main.rs': 'fn main() {}\n',
  })
  r.git('update-ref', 'refs/remotes/upstream/main', first)
  r.git('checkout', '-q', '--orphan', 'main')
  r.git('rm', '-rfq', '.')
  r.commit({ [`${folder}src/lib.rs`]: HEADER + lines(), [`${folder}src/glad/own.rs`]: 'one\n' })
  init(r.root, 'xlsx-engine', first)
  const { commit, changed, own } = distance(r.root, 'xlsx-engine')
  assert.equal(r.git('ls-tree', '-r', '--name-only', commit), `${folder}src/lib.rs`)
  assert.deepEqual(changed, [{ path: 'src/lib.rs', lines: 2 }])
  assert.deepEqual(own, [{ path: 'src/glad/own.rs', lines: 1 }])
})

test('the distance counts changed lines in upstream files, and our own files apart', (t) => {
  const { root, write, git } = updated(t)
  write({ 'packages/zip-gate/src/glad/own.ts': 'one\ntwo\n' })
  git('add', '-A')
  const { changed, own } = distance(root, 'zip-gate')
  // two header lines, one line out and one in
  assert.deepEqual(changed, [{ path: 'src/a.ts', lines: 4 }])
  assert.deepEqual(own, [{ path: 'src/glad/own.ts', lines: 2 }])
})

const record = (count, listed = '`src/a.ts`') =>
  `# Upstream\n\n| engine | upstream commit | changed lines |\n|---|---|---|\n| zip-gate | \`abc\` | ${count} |\n\n### zip-gate\n\n- ${listed}: why. Test: a.test.ts\n`

test('an update shows what upstream changed in the text that ours replaces', (t) => {
  const r = repo(t)
  const at = (name) => `packages/pptx-render/src/${name}.ts`
  const theirs = (n) => `const LIMIT = ${n}
function helper(x: number) {
  return x + LIMIT
}
export const shared = (x: number) => x * ${n}
export function taken(x: number) {
  return helper(shared(x))
}
export function same(x: number) {
  return shared(x)
}
export class Reader {
  read() {
    this.close()
    return ${n}
  }
  close() {
    return ${n}
  }
}
`
  const files = (n) => ({ [at('a')]: theirs(n), [at('build-chart')]: `export const c = ${n}\n` })
  const first = r.commit(files(1))
  const second = r.commit(files(2))
  r.git('update-ref', 'refs/remotes/upstream/main', second)
  r.git('checkout', '-q', '--orphan', 'main')
  r.git('rm', '-rfq', '.')
  const ours = ['taken(x: number)', 'same(x: number)', 'read()'].reduce(
    (text, head) => text.replace(`${head} {\n`, `${head} {\n  if (GLAD) return ours()\n`),
    theirs(1),
  )
  r.commit({ ...files(1), [at('a')]: ours })
  init(r.root, 'pptx-render', first)
  const { conflicts, idle } = update(r.root, 'pptx-render', second)
  assert.deepEqual(conflicts, [])
  // LIMIT serves only the replaced `taken`. Not `same`, which upstream left alone, nor `shared`
  // and `close`, which still run
  assert.deepEqual(
    idle.map(({ path, name }) => `${path} ${name}`),
    [`${at('a')} Reader.read`, `${at('a')} LIMIT`, `${at('build-chart')} (whole file)`],
  )
  assert.match(idle[1].diff, /^@@.*\n-const LIMIT = 1\n\+const LIMIT = 2\n$/)
})

test('the check passes at the recorded distance only, and fails for an unlisted file', (t) => {
  const { root, git, write } = updated(t)
  write({ 'UPSTREAM.md': record(4).replace('abc', vendorCommit(root, 'zip-gate').upstream) })
  assert.deepEqual(check(root, ['zip-gate']).problems, [])
  const real = vendorCommit(root, 'zip-gate').upstream
  write({ 'UPSTREAM.md': record(3).replace('abc', real) })
  assert.match(check(root, ['zip-gate']).problems.join(), /zip-gate: 4 changed lines, 3 recorded/)
  // fewer: an update can have taken a call of ours away
  write({ 'UPSTREAM.md': record(5).replace('abc', real) })
  assert.match(check(root, ['zip-gate']).problems.join(), /5 recorded.*upstream\.mjs lost zip-gate/)
  write({ 'UPSTREAM.md': record(4, 'nothing').replace('abc', real) })
  assert.match(check(root, ['zip-gate']).problems.join(), /src\/a\.ts is changed but not listed/)
  write({ 'UPSTREAM.md': record(4) })
  assert.match(check(root, ['zip-gate']).problems.join(), /records upstream abc/)
  write({ 'UPSTREAM.md': record('open', 'nothing').replace('abc', real) })
  assert.deepEqual(check(root, ['zip-gate']).problems, [])
  git('checkout', '-q', '--', '.')
})

test('the lines of ours that an update took away are listed', (t) => {
  const ours = [3, 'export const v3 = "ours"']
  const { root, git, write, second } = updated(t, lines(ours, [20, 'export const v20 = "ours"']))
  update(root, 'zip-gate', second)
  write({ [FILE]: HEADER + lines(ours, [20, 'export const v20 = "upstream"']) })
  git('commit', '-qa', '--no-edit')
  // the notice too, as upstream's text has it now, is no line of ours any more
  assert.deepEqual(lost(root, 'zip-gate', 'HEAD~1'), [
    'src/a.ts: -export const v20 = 20',
    'src/a.ts: +export const v20 = "ours"',
  ])
})

test('an export of src/glad that no source uses any more fails the check', (t) => {
  const { root, commit } = updated(t)
  const real = vendorCommit(root, 'zip-gate').upstream
  const own = 'packages/zip-gate/src/glad/own.ts'
  const names = ['inEngine', 'outside', 'handedOn', 'inTests', 'here']
  commit({
    'UPSTREAM.md': record(4).replace('abc', real),
    [own]: names.map((n) => `export function ${n}() {}\n`).join('') + 'here()\n',
    'packages/zip-gate/src/glad/index.ts': "export {\n  handedOn,\n  outside,\n} from './own'\n",
    'packages/zip-gate/src/d.ts': "import { inEngine } from './glad/own'\ninEngine()\n",
    'apps/x/src/a.ts': "import { outside } from '@gladoffice/zip-gate'\noutside()\n",
    'packages/zip-gate/tests/own.test.ts': 'inTests()\n',
  })
  assert.deepEqual(uncalled(root, 'zip-gate'), [
    'src/glad/own.ts handedOn',
    'src/glad/own.ts inTests',
  ])
  assert.match(check(root, ['zip-gate']).problems.join(), /own\.ts handedOn: nothing calls it/)
})

test('a checkout without the vendor history is told so, not passed', (t) => {
  const r = repo(t)
  r.commit({ [FILE]: lines(), 'UPSTREAM.md': record(0) })
  assert.match(check(r.root, ['zip-gate']).problems.join(), /no vendor commit/)
})

test('the command line names an unknown command', () => {
  const script = fileURLToPath(new URL('../upstream.mjs', import.meta.url))
  const run = spawnSync(process.execPath, [script, 'wrong'], { encoding: 'utf8' })
  assert.equal(run.status, 2)
  assert.match(run.stderr, /Usage/)
})

test('licence headers compare an engine with its vendor commit, not with the clone base', (t) => {
  const { root, git, second, write } = updated(t)
  const base = git('rev-parse', 'HEAD~1')
  update(root, 'zip-gate', second)
  git('commit', '-q', '--no-edit')
  // c.ts came with the update, untouched: it is upstream's, not a new file of ours
  assert.deepEqual(licenceProblems(root, [base]).problems, [])
  write({ [FILE]: lines([5, 'export const v5 = "ours"']) })
  assert.match(licenceProblems(root, [base]).problems.join(), /a\.ts: changed GenOffice file/)
})
