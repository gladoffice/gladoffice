// SPDX-License-Identifier: Apache-2.0
// The web release workflow (docs/RELEASE.md, The web build's manifest and provenance;
// docs/testing/ci.md, Release gate): .github/workflows/release-web.yml builds the deployed
// folders on a tag, writes their manifest and attests it. The workflow cannot run here, so the
// parts that must not drift are read as text, as apps/desktop/scripts/release-workflow.test.mjs
// does for the desktop release.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { MANIFEST_NAME } from '../release-manifest.mjs'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const read = (path) => readFileSync(join(ROOT, path), 'utf8')
const workflow = read('.github/workflows/release-web.yml')
const jobOf = (name, next) =>
  workflow.slice(
    workflow.indexOf(`\n  ${name}:`),
    next ? workflow.indexOf(`\n  ${next}:`) : undefined,
  )
const build = jobOf('build', 'provenance')
const provenance = jobOf('provenance')
/** the `GLADOFFICE_*` addresses of a text, from `KEY: value` lines or `KEY=value \` lines */
const addresses = (text) =>
  Object.fromEntries(
    [...text.matchAll(/^\s*(GLADOFFICE_[A-Z_]+_URL)(?::\s*|=)(\S+?)(?:\s+\\)?$/gm)].map((m) => [
      m[1],
      m[2],
    ]),
  )

test("the web release builds with the runbook's addresses behind the gate and deploys nothing", () => {
  assert.match(workflow, /on:\s+push:\s+tags: \['v\*'\]/)
  assert.match(workflow, /workflow_dispatch:\s+inputs:\s+skip-release-suite:/)
  // the gate is the reusable one, for tags only, and the owner's skip is the dispatch input
  assert.match(
    workflow,
    /\n {2}gate:\s+if: startsWith\(github\.ref, 'refs\/tags\/'\)\s+uses: \.\/\.github\/workflows\/release-gate\.yml/,
  )
  assert.match(
    workflow,
    /owner-skip: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.skip-release-suite \}\}/,
  )
  assert.match(build, /needs: gate/)
  // the build job only reads the repository: it never holds a signing or a release token
  assert.match(build, /permissions:\s+contents: read\s+steps:/)
  assert.doesNotMatch(build, /id-token|attestations|contents: write/)
  // the build the owner deploys is the runbook's: the same addresses, every pack
  const runbook = read('docs/deploy-cloudflare.md')
  const step5 = runbook.slice(runbook.indexOf('## 5. The deploy build'), runbook.indexOf('## 6.'))
  assert.equal(Object.keys(addresses(step5)).length, 7)
  assert.deepEqual(addresses(build), addresses(step5))
  assert.match(build, /packs: all/)
  assert.match(build, /run: bun run build:site/)
  const at = (text) => build.indexOf(text)
  const steps = [
    'web-setup',
    'release-check.mjs "$GITHUB_REF_NAME"',
    'bun run build:site',
    'node tools/check-deploy.mjs',
    'node tools/release-manifest.mjs --out gladoffice-web-manifest.txt',
    'tar -cf - $folders | gzip -1 > gladoffice-web.tar.gz',
    'actions/upload-artifact',
  ]
  steps.forEach((step, i) => {
    assert.ok(at(step) > 0, step)
    if (i) assert.ok(at(steps[i - 1]) < at(step), `${step} after ${steps[i - 1]}`)
  })
  // nothing is deployed from the workflow: no Cloudflare token, no wrangler
  assert.doesNotMatch(workflow, /wrangler|CLOUDFLARE|secrets\.|bun run deploy/)
  // a tarball of the folders the manifest lists, kept with it as the artifact
  assert.match(
    build,
    /name: gladoffice-web\s+path: \|\s+gladoffice-web\.tar\.gz\s+gladoffice-web-manifest\.txt/,
  )
})

test('the manifest and the tarball are attested by their digests and the manifest is attached to the release', () => {
  assert.equal(MANIFEST_NAME, 'gladoffice-web-manifest.txt')
  assert.match(provenance, /needs: \[gate, build\]\s+if: startsWith\(github\.ref, 'refs\/tags\/'\)/)
  assert.match(
    provenance,
    /permissions:\s+attestations: write\s+contents: write\s+id-token: write\s+steps:/,
  )
  // the signing permission is in this job alone
  assert.equal(workflow.match(/id-token: write/g).length, 1)
  assert.match(
    provenance,
    /uses: actions\/attest-build-provenance@[0-9a-f]{40} # v4\.\d+\.\d+\s+with:\s+subject-path: \|\s+gladoffice-web\.tar\.gz\s+gladoffice-web-manifest\.txt/,
  )
  assert.ok(provenance.indexOf('download-artifact') < provenance.indexOf('attest-build-provenance'))
  assert.ok(provenance.indexOf('attest-build-provenance') < provenance.indexOf('gh release upload'))
  assert.match(
    provenance,
    /gh release upload "\$GITHUB_REF_NAME" gladoffice-web-manifest\.txt --clobber/,
  )
  // the tarball is large: it stays the workflow's artifact and is not uploaded to the release
  assert.doesNotMatch(provenance, /gh release upload[^\n]*tar\.gz/)
  // it builds nothing and checks nothing out
  assert.doesNotMatch(provenance, /actions\/checkout|bun |web-setup/)
  // a release the desktop workflow made first keeps its notes; this one writes the same note
  assert.match(
    provenance,
    /Release suite skipped by owner \(the skip-release-suite input of this run\)\./,
  )
  assert.match(
    read('.github/workflows/desktop-release.yml'),
    /Release suite skipped by owner \(the skip-release-suite input of this run\)\./,
  )
})

test('the tarball holds the folders the manifest lists', (t) => {
  // the workflow's own line, run on a small manifest
  const line = /^\s*(folders=.*)$/m.exec(build)?.[1]
  assert.ok(line, 'the build step names the folders from the manifest')
  if (spawnSync('sh', ['-c', 'echo x | sed -E "s/x/y/"']).status !== 0)
    return t.skip('no sh and sed here')
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-web-folders-'))
  try {
    const hash = 'a'.repeat(64)
    const manifest = ['dist-tmpl/a b.json', 'dist/.vite/m.json', 'dist/index.html', 'dist/z/é']
    writeFileSync(
      join(dir, 'gladoffice-web-manifest.txt'),
      manifest.map((path) => `${hash}  ${path}\n`).join(''),
    )
    const result = spawnSync('sh', ['-c', `${line}; echo $folders`], { cwd: dir, encoding: 'utf8' })
    assert.equal(result.stdout.trim(), 'dist-tmpl dist', result.stderr)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('every action is pinned by commit', () => {
  const files = [
    ...readdirSync(join(ROOT, '.github/workflows')).map((name) => `.github/workflows/${name}`),
    ...readdirSync(join(ROOT, '.github/actions')).map(
      (name) => `.github/actions/${name}/action.yml`,
    ),
  ]
  for (const file of files)
    for (const [, action] of read(file).matchAll(/^\s*-?\s*uses:\s*(\S.*)$/gm))
      if (!action.startsWith('./'))
        assert.match(action, /^[\w./-]+@[0-9a-f]{40} # \S/, `${file}: ${action}`)
})
