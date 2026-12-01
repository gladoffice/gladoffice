// SPDX-License-Identifier: Apache-2.0
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

// These unit suites read corpora, packs, host programs, or repository files outside
// their dependency graph. A dependency's own tests do not run in a consumer's suite.
const externalInputs = new Set([
  // Local corpora, optional binaries, downloaded packs or installed fonts.
  'apps/docs',
  'apps/music',
  'apps/pdf',
  'apps/scene3d',
  'apps/sheets',
  'apps/svg',
  'packages/artboard',
  'packages/cli',
  'packages/docs-core',
  'packages/docx-engine',
  'packages/font-metrics',
  'packages/fonts',
  'packages/html2docx',
  'packages/image-editor',
  'packages/model-library',
  'packages/music-core',
  'packages/office-convert',
  'packages/ooxml-repair',
  'packages/pdf-text',
  'packages/pdf2docx',
  'packages/pptx-artboard',
  'packages/pptx-engine',
  'packages/templates',
  'packages/trace-wasm',
  'packages/tts',
  'packages/viewer-font',
  'packages/viewer-paged',
  // Repository fixtures, tools, site builds and source checks across unrelated workspaces.
  'apps/code',
  'apps/styles-site',
  'apps/web',
  'packages/ai-web',
  'packages/gladdoc',
  'packages/gladsheet',
  'packages/music-library',
  'packages/platform',
  'packages/scene3d-core',
  'packages/stylepick',
  'packages/ui',
  'packages/viewer-kit',
])

const extraInputs = {
  'apps/extension': ['tools/zh-tw.mjs', 'tools/packs/unshared.mjs'],
  'packages/audio-core': ['e2e/fixtures/conversion-matrix/viewers/tone.mp3'],
  'packages/xlsx-gateway': ['packages/templates/src/fixtures/library/cutout.png'],
}

export function workspaceKey(root, workspace, workspaces) {
  const byName = new Map(workspaces.map((w) => [w.name, w]))
  const closure = new Set([workspace])
  for (const w of closure) {
    for (const dep of w.deps) if (byName.has(dep)) closure.add(byName.get(dep))
  }
  const dirs = [...closure].map((w) => w.dir)
  const inputs = [
    ...dirs,
    'bun.lock',
    'package.json',
    ':(top,glob)vitest.*',
    ':(top,glob)tsconfig*.json',
    'tools/test-green-cache.mjs',
    ...(extraInputs[workspace.dir] ?? []),
    ':(exclude,glob)**/node_modules/**',
  ]
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const files = new Map()
  const dirty = new Set(
    git('ls-files', '-zmo', '--exclude-standard', '--', ...inputs)
      .split('\0')
      .filter(Boolean),
  )
  // The fonts package imports this packed file when a consumer loads its main entry.
  if (dirs.includes('packages/fonts')) dirty.add('packages/fonts/hosted/manifest.json')
  for (const entry of git('ls-files', '-sz', '--', ...inputs).split('\0')) {
    if (!entry) continue
    const tab = entry.indexOf('\t')
    const [mode, blob, stage] = entry.slice(0, tab).split(' ')
    if (stage !== '0' || !mode.startsWith('100')) return null
    const file = entry.slice(tab + 1)
    files.set(file, mode + ' ' + blob)
    // The zh-TW siblings generated at install time are ignored by Git.
    if (/[-/]zh\.(ts|json)$/.test(file)) dirty.add(file.replace(/zh\.(ts|json)$/, 'zh-TW.$1'))
  }
  const blobFormat = git('rev-parse', '--show-object-format').trim()
  for (const file of dirty) {
    const stat = lstatSync(join(root, file), { throwIfNoEntry: false })
    if (!stat) files.delete(file)
    else {
      if (!stat.isFile()) return null
      const bytes = readFileSync(join(root, file))
      const blob = createHash(blobFormat)
        .update(`blob ${bytes.length}\0`)
        .update(bytes)
        .digest('hex')
      files.set(file, (stat.mode & 0o100 ? '100755 ' : '100644 ') + blob)
    }
  }
  const hash = createHash('sha256')
  hash.update(
    JSON.stringify([
      process.version,
      process.platform,
      process.arch,
      process.env.CI,
      process.env.NODE_ENV,
      process.env.NODE_OPTIONS,
    ]),
  )
  for (const path of [...files.keys()].sort()) hash.update(`\0${files.get(path)}\0${path}`)
  return hash.digest('hex')
}

// Used as a second Vitest reporter. The parent still checks the whole command's exit status.
export default class GreenReporter {
  onInit(ctx) {
    this.config = ctx.config
  }
  onTestRunEnd(modules, errors, reason) {
    const config = this.config
    if (
      reason !== 'passed' ||
      errors.length ||
      config.bail ||
      config.shard ||
      config.testNamePattern ||
      config.changed ||
      config.related
    )
      return
    let count = 0
    for (const mod of modules) {
      if (mod.state() !== 'passed') return
      for (const t of mod.children.allTests()) {
        if (t.result().state !== 'passed' || t.diagnostic()?.flaky) return
        count++
      }
    }
    if (count && process.env.GLADOFFICE_TEST_VERDICT)
      writeFileSync(process.env.GLADOFFICE_TEST_VERDICT, 'passed')
  }
}

function readRecords(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
}

// Worktrees can finish different suites together. Hold the lock only for the JSON update.
async function recordGreen(file, dir, key) {
  const lock = file + '.lock'
  for (let attempt = 0; ; attempt++) {
    try {
      writeFileSync(lock, '', { flag: 'wx' })
      break
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
      if (attempt === 20) {
        console.warn(
          `Green result unsaved: ${lock} is busy. Remove a stale lock after the other runner exits.`,
        )
        return
      }
      await delay(50)
    }
  }
  try {
    const records = readRecords(file)
    records[dir] = { key, time: new Date().toISOString() }
    writeFileSync(lock, JSON.stringify(records, null, 2) + '\n')
    renameSync(lock, file)
  } catch (error) {
    rmSync(lock, { force: true })
    throw error
  }
}

export async function runCachedSuite(root, workspace, workspaces) {
  if (
    externalInputs.has(workspace.dir) ||
    !/^vitest run(?: --config vitest\.config\.ts| --passWithNoTests)?$/.test(workspace.scripts.test)
  )
    return null
  if (workspace.dir === 'packages/math-latex' && process.env.MATH_CORPUS_REPORT) return null
  const key = workspaceKey(root, workspace, workspaces)
  if (!key) return null
  const file = resolve(
    process.env.GLADOFFICE_TEST_CACHE || join(root, '../tmp/test-green-cache.json'),
  )
  const green = readRecords(file)[workspace.dir]
  if (green?.key === key) {
    console.log(`skipped (green at ${green.time})`)
    return 0
  }
  mkdirSync(dirname(file), { recursive: true })
  const verdict = `${file}.${randomUUID()}.tmp`
  try {
    const result = spawnSync(
      'bun',
      [
        'run',
        '--filter',
        workspace.name,
        'test',
        '--reporter=default',
        '--reporter=' + fileURLToPath(import.meta.url),
      ],
      {
        cwd: root,
        stdio: 'inherit',
        env: { ...process.env, GLADOFFICE_TEST_VERDICT: verdict },
      },
    )
    if (
      result.status === 0 &&
      existsSync(verdict) &&
      workspaceKey(root, workspace, workspaces) === key
    ) {
      await recordGreen(file, workspace.dir, key)
    }
    return result.status ?? 1
  } finally {
    rmSync(verdict, { force: true })
  }
}
