// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Large files outside git: no pictures or fonts in new commits.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, test } from 'node:test'

const script = fileURLToPath(new URL('../check-binaries.mjs', import.meta.url))
const roots = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** a repository with one commit, and a function that commits more files */
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-check-binaries-'))
  roots.push(root)
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
      cwd: root,
      encoding: 'utf8',
    }).trim()
  git('init', '-q')
  const commit = (files) => {
    for (const rel of files) {
      mkdirSync(dirname(join(root, rel)), { recursive: true })
      writeFileSync(join(root, rel), 'x')
    }
    git('add', '-f', ...files)
    git('commit', '-q', '-m', 'files')
    return git('rev-parse', 'HEAD')
  }
  const base = commit(['README.md', 'packages/templates/assets/img/old.webp'])
  const check = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, FORMAT_BASE_REF: '' },
    })
  return { root, base, commit, check }
}

test('rejects pictures and font files in new commits, not the ones that stay', () => {
  const { base, commit, check } = repo()
  commit([
    'apps/docs/src/renderer/fonts/Caladea-Regular.ttf',
    'apps/pdf/assets/fonts/RareHan.ttf.gz',
    'apps/pdf/assets/tessdata/eng.traineddata.gz',
    'apps/web/public/icon-512.png',
    'packages/templates/assets/img/hello.svg',
    'packages/templates/assets/src/hello.png',
    'packages/fonts/hosted/inter/a.woff2',
    'packages/artboard/fonts/b.woff2',
    'packages/model-library/files/models/kenney-a.glb',
    'packages/model-library/catalogue.json',
    'apps/svg/library/index.json',
    'docs/shot.jpg',
  ])
  const result = check('--base', base)
  assert.equal(result.status, 1)
  const named = result.stderr
    .split('\n')
    .filter((line) => line.startsWith('  '))
    .map((line) => line.trim().split(':')[0])
  assert.deepEqual(named, [
    'apps/svg/library/index.json',
    'docs/shot.jpg',
    'packages/artboard/fonts/b.woff2',
    'packages/fonts/hosted/inter/a.woff2',
    'packages/model-library/files/models/kenney-a.glb',
    'packages/templates/assets/img/hello.svg',
    'packages/templates/assets/src/hello.png',
  ])
  assert.match(result.stderr, /hosted\/inter\/a\.woff2: .*assets:pack/)
})

test('rejects the files of a snapshot group and the PDF fonts once packs.json pins them', () => {
  const { root, base, commit, check } = repo()
  const template = 'packages/templates/templates/a.json'
  const font = 'apps/pdf/assets/fonts/RareHan.ttf.gz'
  commit([template, font, 'packages/music-library/library/LICENSE-CONTENT'])
  assert.equal(check('--base', base).status, 0)
  writeFileSync(
    join(root, 'packs.json'),
    JSON.stringify({
      files: { 'apps/pdf/assets/fonts/Other.ttf.gz': ['0', 1, 'pdf-1-01.tar'] },
      snapshots: { templates: { pack: 'templates-1.tar.zst' }, music: { pack: 'music-1.tar.zst' } },
    }),
  )
  const result = check('--base', base)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /templates\/a\.json: .*assets:save/)
  assert.match(result.stderr, /RareHan\.ttf\.gz: .*assets:pack/)
  assert.doesNotMatch(result.stderr, /LICENSE-CONTENT/)
})

test('checks only what changed since the base, and local changes', () => {
  const { root, base, check } = repo()
  // the picture in the base commit was there before
  assert.equal(check('--base', base).status, 0)
  // the first push of a repository has no base: local changes only
  assert.equal(check('--base', '0000000000000000000000000000000000000000').status, 0)
  mkdirSync(join(root, 'packages/fonts/hosted'), { recursive: true })
  writeFileSync(join(root, 'packages/fonts/hosted/new.woff2'), 'x')
  const local = check()
  assert.equal(local.status, 1)
  assert.match(local.stderr, /hosted\/new\.woff2/)
})
