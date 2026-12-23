#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Prints, and with --run runs, the checks a change needs: the unit tests and typechecks of
 * the touched workspaces and of every workspace that depends on them, check:theme-colors
 * when CSS changed, check:english-comments, check:shortcut-notation for UI code, the tool tests of touched tools, and the E2E
 * spec files that cover the touched workspaces.
 *
 *   bun run test:affected                 changes against `next` (committed and uncommitted)
 *   bun run test:affected -- --base main  another base
 *   bun run test:affected -- --run        run the unit checks one after another; stop at the first failure
 *   bun run test:affected -- --run --cached  reuse complete workspace test passes (--no-cache forces a run)
 *   bun run test:affected -- --json       the plan as JSON (`changed` is the number of changed files)
 *
 * E2E is printed, never run (it needs a preview on 4174; AGENTS.md › Commands). The E2E
 * mapping is best effort: a spec covers a workspace when it imports from it (directly or
 * through a local helper), when a word of its file name names it (ALIASES below), or when
 * the spec or one of its helpers changed. A README or a CHANGELOG never touches a workspace.
 * Only directly touched workspaces get E2E specs, not their dependents; a change to a shared
 * package (ui, i18n, platform, artboard) needs judgement about which flows to run. A root file
 * needs a full run, which --run leaves to you: it runs the rest and says so at the end.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FILES as REPLACEMENT_FILES } from './check-replacements.mjs'
import { FOLDERS, readLock } from './packs/packs-lib.mjs'
import { runCachedSuite } from './test-green-cache.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** File-name words of e2e/web specs → the workspace folders they exercise. */
export const ALIASES = {
  docs: ['apps/docs', 'packages/docs-core', 'packages/gladdoc'],
  docx: ['apps/docs', 'packages/docs-core'],
  markdown: ['apps/code', 'packages/markdown-docx'],
  sheets: ['apps/sheets', 'packages/gladsheet'],
  xlsx: ['apps/sheets', 'packages/xlsx-gateway'],
  pdf: ['apps/pdf'],
  slides: ['packages/pptx-artboard', 'packages/artboard'],
  slide: ['packages/pptx-artboard', 'packages/artboard'],
  presenter: ['packages/artboard'],
  pptx: ['packages/pptx-artboard'],
  design: ['packages/artboard'],
  layers: ['packages/artboard'],
  textures: ['packages/artboard'],
  ornament: ['packages/artboard'],
  motion: ['packages/artboard'],
  video: ['packages/artboard'],
  image: ['packages/image-editor'],
  picture: ['packages/image-editor'],
  music: ['apps/music', 'packages/music-core'],
  svg: ['apps/svg'],
  scene3d: ['apps/scene3d', 'packages/scene3d-core'],
  model3d: ['apps/scene3d', 'packages/scene3d-core'],
  code: ['apps/code'],
  audio: ['apps/audio', 'packages/audio-core'],
  viewer: ['packages/viewer-kit'],
  viewers: ['packages/viewer-kit'],
  template: ['packages/templates'],
  style: ['packages/stylepick'],
  font: ['packages/fonts'],
  agent: ['packages/agent-core', 'packages/ai-web'],
  ai: ['packages/ai-web'],
  convert: ['packages/office-convert'],
  converter: ['packages/office-convert'],
  i18n: ['packages/i18n', 'apps/web'],
  shell: ['apps/web'],
  home: ['apps/web'],
  topbar: ['apps/web'],
  theme: ['apps/web', 'packages/ui'],
  startup: ['apps/web'],
  site: ['apps/web'],
}

const ROOT_WIDE = new Set([
  'package.json',
  'bun.lock',
  'tsconfig.base.json',
  'vitest.config.ts',
  'knip.ts',
])
const isCss = (f) => /\.(css|scss|svelte)$/.test(f)
/** sources the duplication check scans (.jscpd.json) */
const isOwnCode = (f) => /^(?:apps|packages)\/.*\.(ts|tsx|js|svelte)$/.test(f)
const isSource = (f) => /\.(ts|tsx|js|mjs|cjs|svelte|css|md)$/.test(f)
// The files check-licence-headers.mjs reads (its SOURCE pattern).
const isLicensed = (f) => /\.(?:ts|tsx|mts|cts|js|mjs|cjs|svelte|astro|css|rs|py|sh)$/.test(f)

/** Workspace folders of the repository: { dir, name, deps, scripts }. */
export function readWorkspaces(root = ROOT) {
  const out = []
  for (const group of ['apps', 'packages']) {
    for (const entry of readdirSync(join(root, group), { withFileTypes: true })) {
      const file = join(root, group, entry.name, 'package.json')
      if (!entry.isDirectory() || !existsSync(file)) continue
      const pkg = JSON.parse(readFileSync(file, 'utf8'))
      const deps = Object.keys({
        ...pkg.dependencies,
        ...pkg.devDependencies,
        ...pkg.peerDependencies,
        ...pkg.optionalDependencies,
      })
      out.push({ dir: `${group}/${entry.name}`, name: pkg.name, deps, scripts: pkg.scripts ?? {} })
    }
  }
  return out
}

/** The import specifiers of every .ts file in e2e/web: { 'e2e/web/x.spec.ts': ['./helpers', …] }. */
export function readE2eImports(root = ROOT) {
  const dir = 'e2e/web'
  const out = {}
  for (const file of readdirSync(join(root, dir))) {
    if (!file.endsWith('.ts')) continue
    const text = readFileSync(join(root, dir, file), 'utf8')
    out[`${dir}/${file}`] = [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(
      (m) => m[1],
    )
  }
  return out
}

/** The workspace folder a repository path belongs to, or null. */
export function workspaceOf(path, workspaces) {
  return workspaces.find((w) => path === w.dir || path.startsWith(`${w.dir}/`))?.dir ?? null
}

/** Workspace folders each e2e file reaches through its imports (local helpers followed). */
export function e2eCoverage(e2eImports, workspaces) {
  const byName = new Map(workspaces.map((w) => [w.name, w.dir]))
  const memo = new Map()
  const visit = (file, seen) => {
    if (memo.has(file)) return memo.get(file)
    const found = { dirs: new Set(), files: new Set([file]) }
    for (const spec of e2eImports[file] ?? []) {
      if (spec.startsWith('.')) {
        const target = posix.normalize(posix.join(posix.dirname(file), spec))
        const local = [target, `${target}.ts`].find((t) => t in e2eImports)
        if (local && !seen.has(local)) {
          const sub = visit(local, new Set([...seen, local]))
          sub.dirs.forEach((d) => found.dirs.add(d))
          sub.files.forEach((f) => found.files.add(f))
        } else if (!local) {
          const dir = workspaceOf(target, workspaces)
          if (dir) found.dirs.add(dir)
        }
      } else {
        const name = spec.startsWith('@')
          ? spec.split('/').slice(0, 2).join('/')
          : spec.split('/')[0]
        if (byName.has(name)) found.dirs.add(byName.get(name))
      }
    }
    memo.set(file, found)
    return found
  }
  const out = {}
  for (const file of Object.keys(e2eImports)) {
    if (!file.endsWith('.spec.ts')) continue
    const { dirs, files } = visit(file, new Set([file]))
    const words = file.slice(file.lastIndexOf('/') + 1, -'.spec.ts'.length).split(/[-.]/)
    for (const word of words) for (const dir of ALIASES[word] ?? []) dirs.add(dir)
    out[file] = { dirs: [...dirs].sort(), files: [...files].sort() }
  }
  return out
}

/** Workspace folders that depend, directly or not, on any of `dirs` (including `dirs`). */
export function withDependents(dirs, workspaces) {
  const nameOf = new Map(workspaces.map((w) => [w.dir, w.name]))
  const result = new Set(dirs)
  let grew = true
  while (grew) {
    grew = false
    const names = new Set([...result].map((d) => nameOf.get(d)))
    for (const w of workspaces) {
      if (!result.has(w.dir) && w.deps.some((d) => names.has(d))) {
        result.add(w.dir)
        grew = true
      }
    }
  }
  return [...result].sort()
}

/**
 * What the public API is made of (docs/spec/agent-connector.md, Contract snapshot): a change
 * here runs tools/api-diff.mjs, which says what the CHANGELOG and `api` need.
 */
export const CONTRACT_SOURCES = [
  'packages/cli/',
  'packages/platform/src/op-catalog.ts',
  'packages/platform/src/op-alias.ts',
  'packages/artboard/src/agent/',
  'packages/docs-core/src/ai/',
  'apps/sheets/src/renderer/ai/',
  'packages/xlsx-gateway/src/domain/workbook-dsl.ts',
  'packages/pptx-ops/',
  'packages/music-core/src/ops',
  'apps/svg/src/agent/',
  'packages/audio-core/src/ops.ts',
  'packages/image-editor/src/agent/',
  'apps/pdf/src/headless/',
  'packages/bridge-protocol/',
  'apps/web/src/control-catalog.ts',
]

/**
 * The workspaces whose suites read data that is only a pin in packs.json, per group
 * (docs/spec/architecture.md, Large files outside git); their dependents follow.
 */
export const PIN_READERS = {
  templates: [
    'packages/ai-web',
    'packages/model-library',
    'packages/platform',
    'packages/pptx-artboard',
    'packages/stylepick',
    'packages/templates',
  ],
  music: ['apps/music', 'packages/music-core', 'packages/music-library'],
  pdf: ['apps/pdf', 'packages/ai-web', 'packages/ocr'],
}

/** The groups of PIN_READERS whose pins differ between two packs.json */
export function changedPins(before, after) {
  const pin = (lock, group) =>
    JSON.stringify(
      group === 'pdf'
        ? Object.entries(lock.files ?? {}).filter(([file]) => file.startsWith(FOLDERS.pdf))
        : (lock.snapshots?.[group] ?? null),
    )
  return Object.keys(PIN_READERS).filter((group) => pin(before, group) !== pin(after, group))
}

/** The most names a command or a report line lists; past it they are summarised. */
const LIST_MAX = 20

const listed = (items) =>
  items.length > LIST_MAX
    ? `${items.slice(0, LIST_MAX).join(', ')} and ${items.length - LIST_MAX} more`
    : items.join(', ')

/** The plan for a list of changed paths. Pure: everything it reads is passed in. */
export function planChecks({
  changed,
  pins = [],
  workspaces,
  e2eImports,
  toolTests = [],
  base = 'next',
}) {
  // other Markdown in a workspace is code: prompt guides are imported and tested
  const code = changed.filter((f) => !/(?:^docs\/.*|(?:^|\/)(?:README|CHANGELOG))\.md$/.test(f))
  const read = [...code, ...pins.flatMap((group) => PIN_READERS[group])]
  const touched = [...new Set(read.map((f) => workspaceOf(f, workspaces)).filter(Boolean))].sort()
  const affected = withDependents(touched, workspaces)
  const byDir = new Map(workspaces.map((w) => [w.dir, w]))
  const commands = []
  if (code.some((f) => f.includes('/i18n/'))) commands.push('node tools/zh-tw.mjs')
  for (const dir of affected) {
    const w = byDir.get(dir)
    if (w.scripts.test) commands.push(`bun run --filter ${w.name} test`)
    if (w.scripts.typecheck) commands.push(`bun run --filter ${w.name} typecheck`)
  }
  const tools = new Set()
  for (const f of changed) {
    const m = /^tools\/(?:(.+)\/)?([^/]+)\.m?js$/.exec(f)
    if (!m) continue
    if (f.startsWith('tools/tests/') && f.endsWith('.test.mjs')) tools.add(f)
    // a tool's tests, also when split by topic (check-web-build.test.mjs, check-web-build-lazy.test.mjs)
    const guess = `tools/tests/${m[2]}.test.mjs`
    const topic = `tools/tests/${m[2]}-`
    for (const t of toolTests) if (t === guess || t.startsWith(topic)) tools.add(t)
    const nested = m[1] ? `tools/${m[1]}/tests/${m[2]}.test.mjs` : null
    if (nested && toolTests.includes(nested)) tools.add(nested)
  }
  // in chunks, so many files cannot overflow the command line
  const toolList = [...tools].sort()
  for (let i = 0; i < toolList.length; i += LIST_MAX)
    commands.push(`node --test ${toolList.slice(i, i + LIST_MAX).join(' ')}`)
  if (code.some((f) => CONTRACT_SOURCES.some((source) => f.startsWith(source))))
    commands.push(`node tools/api-diff.mjs --base ${base}`)
  if (changed.some(isCss)) commands.push('bun run check:theme-colors')
  if (changed.some(isSource)) commands.push('bun run check:english-comments')
  // any tracked text file can name a home folder (quality.md, Code: Home-folder paths)
  if (changed.length) commands.push('bun run check:home-paths')
  if (changed.some(isLicensed)) commands.push('bun run check:licence-headers')
  if (changed.some(isOwnCode))
    for (const gate of ['file-size', 'imports', 'layers', 'cycles', 'worker-imports', 'core-env'])
      commands.push(`bun run check:${gate}`)
  if (changed.some((f) => /(?:^|\/)package\.json$/.test(f))) commands.push('bun run check:new-deps')
  if (changed.some(isOwnCode)) commands.push('bun run check:duplicates')
  // UI code and English strings write shortcuts in Mac notation (quality.md, Shortcut display)
  if (changed.some(isOwnCode) || changed.some((f) => /^(?:apps|packages)\/.*\/en\.json$/.test(f)))
    commands.push('bun run check:shortcut-notation')
  // native selects, date and colour inputs and browser dialogs (shell.md, UI consistency)
  if (changed.some(isOwnCode) || changed.includes('tools/native-controls-pending.json'))
    commands.push('bun run check:native-controls')
  // blocked site data makes reading localStorage throw (quality.md, Code: Blocked storage)
  if (
    changed.some((f) => isOwnCode(f) || /^(?:apps|packages)\/.*\.mjs$/.test(f)) ||
    changed.some((f) =>
      /^tools\/(?:check-storage-access\.mjs|storage-access-allowlist\.json)$/.test(f),
    )
  )
    commands.push('bun run check:storage-access')
  // new text given to .replace() as a string (quality.md, Code: Replacement text)
  if (
    changed.some(
      (f) =>
        REPLACEMENT_FILES.test(f) ||
        /^tools\/(?:check-replacements\.mjs|replacements-allowlist\.json)$/.test(f),
    )
  )
    commands.push('bun run check:replacements')
  // a key of an input method is asked through one helper (quality.md, Enter during IME composition)
  if (changed.some(isOwnCode)) commands.push('bun run check:composing')
  // a test that compares elapsed time with a fixed limit (docs/testing/e2e.md, Timing in tests)
  if (
    changed.some(
      (f) =>
        /(?:^|\/)(?:tests?|e2e)\/|\.(?:test|spec)\.[cm]?[jt]s$/.test(f) ||
        /^tools\/(?:check-timing-asserts|testing\/perf-gate)\.mjs$/.test(f),
    )
  )
    commands.push('bun run check:timing-asserts')
  // a style-only setValue in Sheets drops the cell formula (quality.md, Code)
  if (changed.some((f) => f.startsWith('apps/sheets/src/')))
    commands.push('bun run check:sheets-style-writes')
  // a renamed test, a new command or an edited map can break the coverage map (docs/testing/coverage.md)
  if (changed.some(isOwnCode) || changed.some((f) => f.startsWith('docs/testing/coverage')))
    commands.push('bun run check:coverage-map')

  const coverage = e2eCoverage(e2eImports, workspaces)
  const touchedSet = new Set(touched)
  const changedSet = new Set(changed)
  const e2e = Object.entries(coverage)
    .filter(
      ([, c]) => c.dirs.some((d) => touchedSet.has(d)) || c.files.some((f) => changedSet.has(f)),
    )
    .map(([spec]) => spec)
    .sort()
  const rootWide = changed.filter((f) => ROOT_WIDE.has(f) || f.startsWith('patches/'))
  return { touched, affected, commands, e2e, rootWide }
}

/** What main prints for a plan: lists past LIST_MAX are summarised, so a large diff stays readable. */
export function planReport({ base, changed, plan }) {
  const lines = [`${changed.length} changed file(s) against ${base}.`]
  lines.push(`Touched: ${listed(plan.touched) || 'no workspace'}`)
  const extra = plan.affected.filter((d) => !plan.touched.includes(d))
  if (extra.length) lines.push(`Dependents: ${listed(extra)}`)
  if (plan.rootWide.length)
    lines.push(
      `Root files changed (${listed(plan.rootWide)}): run bun run test:all and bun run typecheck:all.`,
    )
  // the tool-test chunks print as one line, so they never push the checks after them out
  const isToolRun = (c) => c.startsWith('node --test ')
  const files = plan.commands.filter(isToolRun).flatMap((c) => c.split(' ').slice(2))
  const folded =
    files.length > 3
      ? `node --test ${files[0]} … ${files.at(-1)} (${files.length} files)`
      : plan.commands.find(isToolRun)
  const checks = plan.commands.flatMap((c, i) =>
    !isToolRun(c) ? [c] : plan.commands.findIndex(isToolRun) === i ? [folded] : [],
  )
  lines.push('\nChecks:', ...checks.slice(0, LIST_MAX).map((c) => `  ${c}`))
  if (checks.length > LIST_MAX)
    lines.push(`  … and ${checks.length - LIST_MAX} more checks (--json lists them)`)
  if (plan.e2e.length) {
    const run =
      'GLADOFFICE_TEST_URL=http://127.0.0.1:4174 bunx playwright test -c e2e/web/playwright.config.ts --project=chromium --workers=1'
    lines.push('\nE2E (best effort; against a preview on 4174, AGENTS.md › Commands):')
    lines.push(
      plan.e2e.length > LIST_MAX
        ? `  ${plan.e2e.length} spec files: run the whole suite\n  ${run}`
        : `  ${run} \\\n    ${plan.e2e.join(' \\\n    ')}`,
    )
  }
  return lines.join('\n')
}

function git(args, cwd = ROOT) {
  // a branch far ahead of its base lists tens of thousands of paths, past the 1 MB default
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    .split('\n')
    .filter(Boolean)
}

function mergeBase(base, root) {
  try {
    return git(['merge-base', base, 'HEAD'], root)[0]
  } catch {
    console.error(
      `test:affected: no merge base of ${base} and HEAD: fetch ${base}, or pass --base <ref>`,
    )
    process.exit(2)
  }
}

/** The paths changed since the merge base with `base`, committed, uncommitted and untracked. */
export function changedFiles(base, root = ROOT) {
  // from the merge base to the working tree: committed and uncommitted changes in one diff
  const since = mergeBase(base, root)
  const files = new Set([
    // both paths of a moved file: the workspace it left changed too
    ...git(['diff', '--name-only', '--no-renames', since], root),
    ...git(['ls-files', '--others', '--exclude-standard'], root),
  ])
  return [...files].sort()
}

function toolTestFiles() {
  return git(['ls-files', 'tools/*.test.mjs', 'tools/**/*.test.mjs'])
}

async function main(argv) {
  const baseAt = argv.indexOf('--base')
  const base = baseAt >= 0 ? argv[baseAt + 1] : 'next'
  const changed = changedFiles(base)
  const workspaces = readWorkspaces()
  const before = () => JSON.parse(git(['show', `${mergeBase(base, ROOT)}:packs.json`]).join('\n'))
  const plan = planChecks({
    changed,
    pins: changed.includes('packs.json') ? changedPins(before(), readLock(ROOT)) : [],
    workspaces,
    e2eImports: readE2eImports(),
    toolTests: toolTestFiles(),
    base,
  })
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ base, changed: changed.length, ...plan }, null, 2))
    return 0
  }
  console.log(planReport({ base, changed, plan }))
  if (!argv.includes('--run')) return 0
  // Only a plain full run may read or populate the cache. Extra flags (including
  // --no-cache, --bail and --max-failures) keep the ordinary execution path.
  const cached =
    argv.includes('--cached') &&
    argv.every(
      (arg, i) =>
        ['--', '--run', '--cached', '--base'].includes(arg) || (i === baseAt + 1 && baseAt >= 0),
    )
  const suites = new Map(workspaces.map((w) => [`bun run --filter ${w.name} test`, w]))
  for (const c of plan.commands) {
    console.log(`\n$ ${c}`)
    const suite = cached && suites.get(c)
    const status =
      (suite ? await runCachedSuite(ROOT, suite, workspaces) : null) ??
      spawnSync(c, { cwd: ROOT, stdio: 'inherit', shell: true }).status
    if (status !== 0) {
      console.error(`\nFailed: ${c}`)
      return status ?? 1
    }
  }
  if (plan.rootWide.length)
    console.log(
      `\nThe checks above passed. Root files changed (${listed(plan.rootWide)}), so the full suite is still needed: bun run test:all and bun run typecheck:all.`,
    )
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exit(await main(process.argv.slice(2)))
