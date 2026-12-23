// SPDX-License-Identifier: Apache-2.0
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { mainCheckoutParent } from './corpus/corpus.mjs'
import { readLock } from './packs/packs-lib.mjs'
import { snapshotState } from './packs/snapshots.mjs'

// These unit suites read corpora, packs, host programs, or repository files outside
// their dependency graph. A dependency's own tests do not run in a consumer's suite.
const externalInputs = new Set([
  // Enumerate local directory entries (the bridge also opens real host sockets).
  'apps/extension',
  'packages/bridge-protocol',
  'packages/pptx-ops',
  // Local corpora, optional binaries, downloaded packs or installed fonts.
  'apps/docs',
  'apps/music',
  'apps/pdf',
  'apps/scene3d',
  'apps/sheets',
  'apps/svg',
  'packages/artboard',
  'packages/cli',
  'packages/cutout',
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
  'packages/audio-core': [
    'e2e/fixtures/conversion-matrix/viewers/tone.mp3',
    'docs/format/gladaudio.md',
  ],
  'packages/viewer-video': ['e2e/fixtures/conversion-matrix/viewers/clip.mp4'],
  'packages/xlsx-gateway': ['packages/templates/src/fixtures/library/cutout.png'],
}

export function workspaceKey(root, workspace, workspaces) {
  const byName = new Map(workspaces.map((w) => [w.name, w]))
  const closure = new Set([workspace])
  for (const w of closure) {
    for (const dep of w.deps) if (byName.has(dep)) closure.add(byName.get(dep))
  }
  const dirs = [...closure].map((w) => w.dir)
  // Vitest discovers tests and loads dotenv files regardless of Git's ignore rules.
  const localInputs = [
    ':(top,glob).env*',
    `:(top,glob)${workspace.dir}/.env*`,
    ...dirs.flatMap((dir) => [dir + '/src', dir + '/tests']),
    ...(extraInputs[workspace.dir] ?? []),
  ]
  const inputs = [
    ...dirs,
    ...localInputs,
    'bun.lock',
    'package.json',
    ':(top,glob)vitest.*',
    ':(top,glob)tsconfig*.json',
    // bun.lock holds only a patch's path; suites read the helpers and the sheets fixtures
    'patches',
    'tools/testing',
    'fixtures/sheets',
    'tools/test-green-cache.mjs',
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
  for (const file of git('ls-files', '-oz', '--exclude=node_modules/', '--', ...localInputs).split(
    '\0',
  ))
    if (file) dirty.add(file)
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
  // Data in a snapshot pack is ignored by Git, so its pin stands for it.
  for (const [dir, group] of [
    ['packages/templates', 'templates'],
    ['packages/music-library', 'music'],
  ]) {
    if (!dirs.includes(dir)) continue
    const lock = readLock(root)
    const state = snapshotState(root, lock, group)
    if (state === 'edit' || state === 'stale') return null
    if (state === 'ok') files.set(`packs.json#${group}`, lock.snapshots[group].pack)
  }
  const blobFormat = git('rev-parse', '--show-object-format').trim()
  const buffer = Buffer.allocUnsafe(64 * 1024)
  for (const file of dirty) {
    const stat = lstatSync(join(root, file), { throwIfNoEntry: false })
    if (!stat) files.delete(file)
    else {
      if (!stat.isFile()) return null
      const blob = createHash(blobFormat).update(`blob ${stat.size}\0`)
      const fd = openSync(join(root, file), 'r')
      try {
        let length
        while ((length = readSync(fd, buffer)) > 0) blob.update(buffer.subarray(0, length))
      } finally {
        closeSync(fd)
      }
      files.set(file, (stat.mode & 0o100 ? '100755 ' : '100644 ') + blob.digest('hex'))
    }
  }
  const hash = createHash('sha256')
  hash.update(
    JSON.stringify([
      process.version,
      process.platform,
      process.arch,
      tmpdir(),
      process.env.CI,
      process.env.NODE_ENV,
      process.env.NODE_OPTIONS,
      process.env.TZ,
      process.env.LANG,
      Object.keys(process.env)
        .filter((name) => /^(?:GLADOFFICE_|VITE_|VITEST_|LC_)/.test(name))
        .filter((name) => name !== 'GLADOFFICE_TEST_CACHE' && name !== 'GLADOFFICE_TEST_VERDICT')
        .sort()
        .map((name) => [name, process.env[name]]),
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

let warned = false
function warnCache(file, error) {
  if (warned) return
  warned = true
  console.warn(
    `Cannot use test cache ${file}. Check its contents and permissions. ${error.message}`,
  )
}

function readRecords(file) {
  try {
    const records = JSON.parse(readFileSync(file, 'utf8'))
    if (
      !records ||
      typeof records !== 'object' ||
      Array.isArray(records) ||
      !Object.values(records).every(
        (r) =>
          typeof r?.key === 'string' &&
          /^[\da-f]{64}$/.test(r.key) &&
          typeof r.time === 'string' &&
          Number.isFinite(Date.parse(r.time)),
      )
    )
      throw new Error('Invalid green records.')
    return records
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return {}
    warnCache(file, error)
    return null
  }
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
    if (!records) {
      rmSync(lock)
      return
    }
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
  const file = resolve(
    process.env.GLADOFFICE_TEST_CACHE || join(mainCheckoutParent(), 'tmp/test-green-cache.json'),
  )
  const records = readRecords(file)
  if (!records) return null
  const key = workspaceKey(root, workspace, workspaces)
  if (!key) return null
  const green = records[workspace.dir]
  if (green?.key === key) {
    console.log(`skipped (green at ${green.time})`)
    return 0
  }
  const verdict = `${file}.${randomUUID()}.tmp`
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(verdict, '', { flag: 'wx' })
  } catch (error) {
    warnCache(file, error)
    return null
  }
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
  try {
    if (
      result.status === 0 &&
      readFileSync(verdict, 'utf8') === 'passed' &&
      workspaceKey(root, workspace, workspaces) === key
    ) {
      await recordGreen(file, workspace.dir, key)
    }
  } catch (error) {
    warnCache(file, error)
  } finally {
    rmSync(verdict, { force: true })
  }
  return result.status ?? 1
}
