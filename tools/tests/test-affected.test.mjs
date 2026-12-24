// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  PIN_READERS,
  changedFiles,
  changedPins,
  e2eCoverage,
  planChecks,
  planReport,
  readWorkspaces,
  withDependents,
  workspaceOf,
} from '../test-affected.mjs'

const ws = (dir, name, deps = [], scripts = { test: 'vitest run', typecheck: 'tsc' }) => ({
  dir,
  name,
  deps,
  scripts,
})
const workspaces = [
  ws('packages/i18n', '@gladoffice/i18n'),
  ws('packages/ui', '@gladoffice/ui', ['@gladoffice/i18n']),
  ws('packages/music-core', '@gladoffice/music-core'),
  ws('apps/music', '@gladoffice/music', ['@gladoffice/music-core', '@gladoffice/ui']),
  ws('apps/pdf', '@gladoffice/pdf', ['@gladoffice/ui']),
  ws('packages/no-tests', '@gladoffice/no-tests', [], {}),
]
const e2eImports = {
  'e2e/web/helpers.ts': ['@playwright/test'],
  'e2e/web/pdf-helpers.ts': ['./helpers', '../../apps/pdf/src/engine/pdfium/text'],
  'e2e/web/pdf-forms.spec.ts': ['./pdf-helpers'],
  'e2e/web/music.spec.ts': ['./helpers'],
  'e2e/web/score-import.spec.ts': ['@gladoffice/music-core'],
  'e2e/web/shell.spec.ts': ['./helpers'],
}

test('workspaceOf finds the workspace folder of a path, not a folder with the same prefix', () => {
  assert.equal(workspaceOf('apps/music/src/App.svelte', workspaces), 'apps/music')
  assert.equal(workspaceOf('apps/musicbox/x.ts', workspaces), null)
  assert.equal(workspaceOf('docs/spec/music.md', workspaces), null)
})

test('withDependents follows the dependency graph transitively', () => {
  assert.deepEqual(withDependents(['packages/i18n'], workspaces), [
    'apps/music',
    'apps/pdf',
    'packages/i18n',
    'packages/ui',
  ])
  assert.deepEqual(withDependents(['packages/music-core'], workspaces), [
    'apps/music',
    'packages/music-core',
  ])
})

// The repository's own graph: gladdoc's round-trip test went red with a docx-engine change
// because the integration gate did not run it (docs/testing/ci.md).
test('a docx-engine change runs every workspace that depends on it, a leaf change only itself', () => {
  const repo = readWorkspaces()
  const suites = (path) =>
    planChecks({ changed: [path], workspaces: repo, e2eImports: {} })
      .commands.map((c) => /^bun run --filter (\S+) test$/.exec(c)?.[1])
      .filter(Boolean)
  const engine = suites('packages/docx-engine/src/parse.ts')
  // gladdoc declares docx-engine only in devDependencies
  assert.ok(engine.includes('@gladoffice/gladdoc'))
  // every workspace that depends on a direct dependent is selected too
  const direct = new Set(
    repo.filter((w) => w.deps.includes('@gladoffice/docx-engine')).map((w) => w.name),
  )
  for (const w of repo)
    if (w.scripts.test && w.deps.some((d) => direct.has(d))) assert.ok(engine.includes(w.name))
  assert.ok(engine.includes('@gladoffice/web'))
  assert.deepEqual(suites('apps/extension/src/background.ts'), ['@gladoffice/extension'])
})

test('e2eCoverage maps specs by imports through helpers and by file-name words', () => {
  const c = e2eCoverage(e2eImports, workspaces)
  assert.deepEqual(c['e2e/web/pdf-forms.spec.ts'].dirs, ['apps/pdf'])
  assert.ok(c['e2e/web/pdf-forms.spec.ts'].files.includes('e2e/web/helpers.ts'))
  assert.deepEqual(c['e2e/web/music.spec.ts'].dirs, ['apps/music', 'packages/music-core'])
  assert.deepEqual(c['e2e/web/score-import.spec.ts'].dirs, ['packages/music-core'])
  assert.equal(c['e2e/web/helpers.ts'], undefined)
})

test('planChecks runs tests and typechecks of touched workspaces and their dependents', () => {
  const plan = planChecks({ changed: ['packages/music-core/src/score.ts'], workspaces, e2eImports })
  assert.deepEqual(plan.touched, ['packages/music-core'])
  assert.deepEqual(plan.commands, [
    'bun run --filter @gladoffice/music test',
    'bun run --filter @gladoffice/music typecheck',
    'bun run --filter @gladoffice/music-core test',
    'bun run --filter @gladoffice/music-core typecheck',
    'bun run check:english-comments',
    'bun run check:home-paths',
    'bun run check:licence-headers',
    'bun run check:file-size',
    'bun run check:imports',
    'bun run check:layers',
    'bun run check:cycles',
    'bun run check:worker-imports',
    'bun run check:core-env',
    'bun run check:duplicates',
    'bun run check:shortcut-notation',
    'bun run check:native-controls',
    'bun run check:storage-access',
    'bun run check:composing',
    'bun run check:locale-calls',
    'bun run check:coverage-map',
  ])
  assert.deepEqual(plan.e2e, ['e2e/web/music.spec.ts', 'e2e/web/score-import.spec.ts'])
})

test('a changed data pin runs the suites that read the data', () => {
  const plan = planChecks({ changed: ['packs.json'], pins: ['music'], workspaces, e2eImports })
  assert.deepEqual(plan.touched, ['apps/music', 'packages/music-core'])
  assert.ok(plan.commands.includes('bun run --filter @gladoffice/music-core test'))
  assert.deepEqual(planChecks({ changed: ['packs.json'], workspaces, e2eImports }).touched, [])
})

test('changedPins names the snapshots and the PDF files whose pins differ', () => {
  const lock = (templates, font) => ({
    files: {
      'apps/pdf/assets/fonts/a.ttf.gz': [font, 1, 'pdf-1-01.tar'],
      'b.webp': [font, 1, 'x'],
    },
    snapshots: { templates: { pack: templates }, music: { pack: 'music-1' } },
  })
  assert.deepEqual(changedPins(lock('t-1', '0'), lock('t-1', '0')), [])
  assert.deepEqual(changedPins(lock('t-1', '0'), lock('t-2', '1')), ['templates', 'pdf'])
  assert.deepEqual(changedPins({ files: {} }, lock('t-1', '0')), ['templates', 'music', 'pdf'])
})

test('every workspace a data pin runs exists', () => {
  const dirs = readWorkspaces().map((w) => w.dir)
  for (const dir of Object.values(PIN_READERS).flat()) assert.ok(dirs.includes(dir), dir)
})

test('planChecks adds the theme check for CSS, zh-TW for dictionaries, and skips missing scripts', () => {
  const plan = planChecks({
    changed: ['packages/ui/src/i18n/fr.ts', 'packages/ui/src/tokens.css', 'packages/no-tests/a.ts'],
    workspaces,
    e2eImports,
  })
  assert.equal(plan.commands[0], 'node tools/zh-tw.mjs')
  assert.ok(plan.commands.includes('bun run check:theme-colors'))
  assert.ok(plan.commands.includes('bun run check:shortcut-notation'))
  // own code may bring a native control back (shell.md, UI consistency)
  assert.ok(plan.commands.includes('bun run check:native-controls'))
  assert.ok(!plan.commands.some((c) => c.includes('no-tests')))
  assert.ok(!plan.commands.includes('bun run check:sheets-style-writes'))
  // ui is not named by any spec here, so only its direct E2E would show: none
  assert.deepEqual(plan.e2e, [])
})

test('planChecks runs the timing-assertion check for a changed test', () => {
  for (const changed of ['e2e/web/shell.spec.ts', 'packages/music-core/tests/score.test.ts'])
    assert.ok(
      planChecks({ changed: [changed], workspaces, e2eImports }).commands.includes(
        'bun run check:timing-asserts',
      ),
    )
  const source = planChecks({
    changed: ['packages/music-core/src/score.ts'],
    workspaces,
    e2eImports,
  })
  assert.ok(!source.commands.includes('bun run check:timing-asserts'))
})

test('planChecks runs the Sheets style-write check for Sheets source', () => {
  const plan = planChecks({
    changed: ['apps/sheets/src/renderer/univer-sync/load.ts'],
    workspaces,
    e2eImports,
  })
  assert.ok(plan.commands.includes('bun run check:sheets-style-writes'))
})

test('planChecks maps tools to their tests, changed specs and helpers to their specs, root files to a full run', () => {
  const plan = planChecks({
    changed: ['tools/zh-tw.mjs', 'e2e/web/helpers.ts', 'package.json'],
    workspaces,
    e2eImports,
    toolTests: ['tools/tests/zh-tw.test.mjs'],
  })
  assert.ok(plan.commands.includes('node --test tools/tests/zh-tw.test.mjs'))
  assert.deepEqual(plan.e2e, [
    'e2e/web/music.spec.ts',
    'e2e/web/pdf-forms.spec.ts',
    'e2e/web/shell.spec.ts',
  ])
  assert.deepEqual(plan.rootWide, ['package.json'])
})

test('a changed dependency patch needs a full run', () => {
  const plan = planChecks({ changed: ['patches/a@1.patch'], workspaces, e2eImports })
  assert.deepEqual(plan.rootWide, ['patches/a@1.patch'])
})

test('a prompt guide counts as code of its workspace, a README does not', () => {
  const touched = (file) => planChecks({ changed: [file], workspaces, e2eImports }).touched
  assert.deepEqual(touched('packages/music-core/src/ai/prompts/base.md'), ['packages/music-core'])
  assert.deepEqual(touched('packages/music-core/README.md'), [])
  assert.deepEqual(touched('packages/music-core/CHANGELOG.md'), [])
})

test('planChecks names the source gates for own code, the dependency gate for a package.json', () => {
  const commands = (file) => planChecks({ changed: [file], workspaces, e2eImports }).commands
  const gates = ['file-size', 'imports', 'layers', 'cycles', 'worker-imports', 'core-env']
  const source = commands('packages/music-core/src/score.ts')
  for (const gate of gates) assert.ok(source.includes(`bun run check:${gate}`), gate)
  assert.ok(!source.includes('bun run check:new-deps'))
  assert.ok(commands('packages/music-core/package.json').includes('bun run check:new-deps'))
  assert.ok(commands('package.json').includes('bun run check:new-deps'))
})

test('planChecks runs every test file of a tool split by topic (name-topic.test.mjs)', () => {
  const plan = planChecks({
    changed: ['tools/check-web-build.mjs'],
    workspaces,
    e2eImports,
    toolTests: [
      'tools/tests/check-web-build.test.mjs',
      'tools/tests/check-web-build-lazy.test.mjs',
      'tools/tests/check-web-performance.test.mjs',
    ],
  })
  assert.ok(
    plan.commands.includes(
      'node --test tools/tests/check-web-build-lazy.test.mjs tools/tests/check-web-build.test.mjs',
    ),
  )
})

test('docs-only changes ask only for the English-comments and home-path checks', () => {
  const plan = planChecks({
    changed: ['docs/spec/music.md', 'packages/music-core/README.md'],
    workspaces,
    e2eImports,
  })
  assert.deepEqual(plan.commands, ['bun run check:english-comments', 'bun run check:home-paths'])
  assert.deepEqual(plan.e2e, [])
})

test('planChecks runs the API diff when the public API may have changed', () => {
  const plan = planChecks({
    changed: ['packages/music-core/src/ops/catalog.ts'],
    workspaces,
    e2eImports,
    base: 'main',
  })
  assert.ok(plan.commands.includes('node tools/api-diff.mjs --base main'))
  const other = planChecks({
    changed: ['packages/music-core/src/score.ts'],
    workspaces,
    e2eImports,
  })
  assert.ok(!other.commands.some((c) => c.includes('api-diff')))
})

test('a large diff gives short commands and a summarised report', () => {
  const toolTests = Array.from({ length: 400 }, (_, i) => `tools/tests/tool-${i}.test.mjs`)
  const changed = [
    ...Array.from({ length: 20_000 }, (_, i) => `apps/music/src/file-${i}.ts`),
    ...toolTests,
  ]
  const plan = planChecks({
    changed,
    workspaces,
    e2eImports,
    toolTests: [...toolTests, 'tools/tests/slow-and-unchanged.test.mjs'],
  })
  // one command line stays far below the shell's argument limit
  for (const c of plan.commands) assert.ok(c.length < 2000, c.slice(0, 80))
  // the changed tool tests in chunks of 20, never a glob that takes unchanged or untracked ones
  const runs = plan.commands.filter((c) => c.startsWith('node --test '))
  assert.equal(runs.length, 20)
  const ran = runs.flatMap((c) => c.split(' ').slice(2))
  assert.deepEqual(ran.toSorted(), toolTests.toSorted())
  const report = planReport({ base: 'next', changed, plan })
  assert.ok(report.length < 4000, `report is ${report.length} characters`)
  assert.match(report, /20400 changed file\(s\) against next/)
  assert.doesNotMatch(report, /file-19999/)
  // the 20 tool-test commands print as one line, and the checks after them stay in view
  assert.match(report, /^ {2}node --test tools\/tests\/tool-0\.test\.mjs … \S+ \(400 files\)$/m)
  assert.equal(report.match(/node --test/g).length, 1)
  assert.match(report, /^ {2}bun run check:english-comments$/m)

  const many = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${i}`)
  const wide = planReport({
    base: 'next',
    changed: many('apps/a', 3),
    plan: {
      touched: many('apps/a', 30),
      affected: [...many('apps/a', 30), ...many('packages/d', 25)],
      commands: many('bun run check:c', 25),
      e2e: many('e2e/web/s', 30).map((s) => `${s}.spec.ts`),
      rootWide: [],
    },
  })
  assert.match(wide, /^Touched: apps\/a0, .* and 10 more$/m)
  assert.match(wide, /^Dependents: packages\/d0, .* and 5 more$/m)
  assert.match(wide, /30 spec files: run the whole suite/)
  assert.doesNotMatch(wide, /s29\.spec/)
  assert.match(wide, /^ {2}… and 5 more checks \(--json lists them\)$/m)
})

test('changedFiles names both paths of a moved file', () => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-test-affected-'))
  try {
    const git = (...args) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root })
    git('init', '-q', '-b', 'next')
    writeFileSync(join(root, 'old.ts'), 'export const a = 1\n'.repeat(40))
    git('add', '.')
    git('commit', '-q', '-m', 'seed')
    git('mv', 'old.ts', 'new.ts')
    assert.deepEqual(changedFiles('next', root), ['new.ts', 'old.ts'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a passing run with a changed root file succeeds and says the full suite is still needed', () => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-test-affected-'))
  try {
    const source = fileURLToPath(new URL('../..', import.meta.url))
    for (const dir of ['apps', 'packages', 'e2e/web', 'tools'])
      mkdirSync(join(root, dir), { recursive: true })
    for (const path of [
      'corpus/corpus.mjs',
      'packs',
      'check-replacements.mjs',
      'test-affected.mjs',
    ])
      cpSync(join(source, 'tools', path), join(root, 'tools', path), { recursive: true })
    symlinkSync(join(source, 'node_modules'), join(root, 'node_modules'), 'junction')
    writeFileSync(join(root, '.gitignore'), 'node_modules\n')
    writeFileSync(join(root, 'bun.lock'), 'lock')
    const scripts = { 'check:home-paths': 'echo ran-home-paths' }
    writeFileSync(join(root, 'package.json'), JSON.stringify({ private: true, scripts }))
    const git = (...args) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root })
    git('init', '-q', '-b', 'next')
    git('add', '.')
    git('commit', '-q', '-m', 'seed')
    writeFileSync(join(root, 'bun.lock'), 'changed')
    const run = spawnSync(process.execPath, ['tools/test-affected.mjs', '--run'], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(run.status, 0, run.stderr)
    assert.match(run.stdout, /ran-home-paths/)
    assert.match(run.stdout, /bun\.lock.*the full suite is still needed.*\n$/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("changedFiles reads a diff past git's 1 MB default output", () => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-test-affected-'))
  try {
    const git = (...args) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root })
    git('init', '-q', '-b', 'next')
    writeFileSync(join(root, 'seed.txt'), '')
    git('add', 'seed.txt')
    git('commit', '-q', '-m', 'seed')
    const long = 'x'.repeat(80)
    for (let i = 0; i < 14_000; i++) writeFileSync(join(root, `${long}-${i}.txt`), '')
    const files = changedFiles('next', root)
    assert.equal(files.length, 14_000)
    assert.ok(files.join('\n').length > 1024 * 1024)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
