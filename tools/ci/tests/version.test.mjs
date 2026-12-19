// SPDX-License-Identifier: Apache-2.0
// version:set, check:versions and release:tag (tools/ci/version.mjs) on a temporary copy of
// the files that hold the release version.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { VERSION_FILES, versionProblems } from '../release-check.mjs'
import { setVersion, tagRelease, versionDisagreements } from '../version.mjs'

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
const files = [...new Set(Object.values(VERSION_FILES).map(([file]) => file))]
const current = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).version

function withCopy(run) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-version-'))
  try {
    for (const file of files) {
      mkdirSync(dirname(join(root, file)), { recursive: true })
      copyFileSync(join(repoRoot, file), join(root, file))
    }
    run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
const snapshot = (root) => files.map((file) => readFileSync(join(root, file), 'utf8'))
const readFrom = (root) => (path) => readFileSync(join(root, path), 'utf8')

test('the repository carries one version in every place of VERSION_FILES', () => {
  assert.deepEqual(versionDisagreements(), [])
})

test('version:set writes the version into every place and nothing else', () =>
  withCopy((root) => {
    const before = snapshot(root)
    const next = `${current}.1`
    assert.deepEqual(setVersion(next, root).sort(), [...files].sort())
    assert.deepEqual(versionDisagreements(root), [])
    assert.deepEqual(versionProblems(`v${next}`, { readFile: readFrom(root) }), [])
    // each file changes only where it said the old version
    snapshot(root).forEach((text, i) =>
      assert.equal(
        text,
        before[i].replaceAll(`"${current}"`, `"${next}"`).replaceAll(`'${current}'`, `'${next}'`),
        files[i],
      ),
    )
  }))

test('version:set refuses a version that is not semver or not newer, and writes nothing', () =>
  withCopy((root) => {
    const before = snapshot(root)
    for (const version of ['1.2', 'v9.0.0', '9.0.0-', current, '0.9.0', '1.0.0-alpha.0'])
      assert.throws(() => setVersion(version, root), /not a semantic version|not newer/, version)
    assert.deepEqual(snapshot(root), before)
  }))

test('check:versions names each file that disagrees with package.json', () =>
  withCopy((root) => {
    const sh = join(root, 'packages/cli/connector/install.sh')
    writeFileSync(sh, readFileSync(sh, 'utf8').replace(`"${current}"`, '"0.0.1"'))
    assert.deepEqual(versionDisagreements(root), [
      `packages/cli/connector/install.sh says 0.0.1, package.json ${current}`,
    ])
  }))

test('release:tag commits "Version <version>" and tags it, in a clean tree only', () =>
  withCopy((root) => {
    const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
    const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim()
    git('init', '-q', '-b', 'main')
    git('add', '.')
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'start')
    const saved = { ...process.env }
    Object.assign(process.env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' })
    try {
      writeFileSync(join(root, 'stray.txt'), 'x')
      assert.throws(() => tagRelease('9.0.0', root), /working tree has changes/)
      rmSync(join(root, 'stray.txt'))
      assert.equal(tagRelease('9.0.0', root), 'main')
    } finally {
      process.env = saved
    }
    assert.equal(
      git('log', '-1', '--format=%s|%an <%ae>'),
      'Version 9.0.0|Tom Chen <tomchen.org@gmail.com>',
    )
    assert.equal(git('cat-file', '-t', 'v9.0.0'), 'tag')
    assert.equal(git('status', '--porcelain'), '')
    assert.deepEqual(versionDisagreements(root), [])
    assert.throws(() => tagRelease('9.0.0', root), /not newer|exists already/)
  }))
