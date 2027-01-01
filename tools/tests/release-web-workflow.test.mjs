// SPDX-License-Identifier: Apache-2.0
// The web release workflow (docs/RELEASE.md, The web build's manifest and provenance;
// docs/testing/ci.md, Release gate): .github/workflows/release-web.yml builds the deployed
// folders on a tag, writes their manifest, attests it and, once the owner approves, deploys
// that build to Cloudflare. The workflow cannot run here, so the parts that must not drift
// are read as text, as apps/desktop/scripts/release-workflow.test.mjs does for the desktop
// release.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { MANIFEST_NAME, SITES } from '../release-manifest.mjs'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const read = (path) => readFileSync(join(ROOT, path), 'utf8')
const workflow = read('.github/workflows/release-web.yml')
const jobOf = (name, next) =>
  workflow.slice(
    workflow.indexOf(`\n  ${name}:`),
    next ? workflow.indexOf(`\n  ${next}:`) : undefined,
  )
const PLATFORMS = JSON.parse(read('packages/cli/native/platforms.json'))
const OTHERS = Object.keys(PLATFORMS).filter((key) => !key.startsWith('darwin-'))
const cliNative = read('.github/workflows/cli-native.yml')
const build = jobOf('build', 'provenance')
const provenance = jobOf('provenance', 'cli-provenance')
const cliProvenance = jobOf('cli-provenance', 'cli-provenance-macos')
const cliProvenanceMacos = jobOf('cli-provenance-macos', 'on-main')
const onMain = jobOf('on-main', 'deploy')
const deploy = jobOf('deploy', 'publish')
const publish = jobOf('publish', 'npm')
const npm = jobOf('npm')
/** the text of one step of a job, from its `- name:` line to the next step */
const stepOf = (job, name) => {
  const start = job.indexOf(`- name: ${name}`)
  assert.ok(start >= 0, `a step named ${name}`)
  const next = job.indexOf('\n      - ', start + 1)
  return job.slice(start, next < 0 ? undefined : next)
}
/** the shell script of a step whose `run: |` is its last key */
const scriptOf = (step) =>
  step
    .slice(step.indexOf('run: |') + 'run: |'.length)
    .split('\n')
    .map((line) => line.slice(10))
    .join('\n')
/** the `GLADOFFICE_*` addresses of a text, from `KEY: value` lines or `KEY=value \` lines */
const addresses = (text) =>
  Object.fromEntries(
    [...text.matchAll(/^\s*(GLADOFFICE_[A-Z_]+_URL)(?::\s*|=)(\S+?)(?:\s+\\)?$/gm)].map((m) => [
      m[1],
      m[2],
    ]),
  )

test("the web release builds with the runbook's addresses behind the gate and keeps Cloudflare out of the build", () => {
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
    // outside the checkout, which must stay clean for the sites' build records
    '(cd packages/cli && npm pack --pack-destination "$RUNNER_TEMP/cli/packed")',
    // the optional dependencies go into an unpacked copy, packed again with the same files
    'node packages/cli/scripts/native-packages.mjs cli "$RUNNER_TEMP/cli/package"',
    'npm pack "$RUNNER_TEMP/cli/package" --pack-destination "$RUNNER_TEMP/cli/staged" --ignore-scripts',
    'diff <(tar -tzf "$RUNNER_TEMP"/cli/packed/gladoffice-*.tgz | sort) <(tar -tzf "$RUNNER_TEMP/$1.tgz" | sort)',
    'npm pkg delete optionalDependencies',
    'stage gladoffice-cli\n',
    `stage gladoffice-no-macos ${OTHERS.join(',')}\n`,
    'diff -r "$RUNNER_TEMP/cli/check/gladoffice-cli" "$RUNNER_TEMP/cli/check/gladoffice-no-macos"',
    'git status --porcelain --untracked-files=normal',
    'name: gladoffice-cli',
    '${{ runner.temp }}/gladoffice-cli.tgz\n            ${{ runner.temp }}/gladoffice-no-macos.tgz',
    'uses: ./.github/actions/office-converter',
    'bun run build:site',
    'node tools/check-deploy.mjs',
    'node tools/release-manifest.mjs --out gladoffice-web-manifest.txt',
    'tar -cf - $folders | gzip -1 > gladoffice-web.tar.gz',
    'name: gladoffice-web\n',
  ]
  steps.forEach((step, i) => {
    assert.ok(at(step) > 0, step)
    if (i) assert.ok(at(steps[i - 1]) < at(step), `${step} after ${steps[i - 1]}`)
  })
  // the build and the signing job never see a Cloudflare token and never run wrangler
  assert.doesNotMatch(build + provenance, /wrangler|CLOUDFLARE|secrets\./)
  // a tarball of the folders the manifest lists, kept with it as the artifact
  assert.match(
    build,
    /name: gladoffice-web\s+path: \|\s+gladoffice-web\.tar\.gz\s+gladoffice-web-manifest\.txt/,
  )
})

test("the web release, the desktop release and the suites' build carry one pinned office converter, checked against its hash", () => {
  const step = read('.github/actions/office-converter/action.yml')
  const uses = 'uses: ./.github/actions/office-converter\n'
  const suite = read('.github/actions/web-build/action.yml')
  assert.ok(suite.includes(uses) && suite.indexOf(uses) < suite.indexOf('bun run build:web'))
  assert.ok(read('.github/workflows/desktop-release.yml').includes(uses))
  assert.match(step, /apps\/desktop\/converter\.json/)
  assert.match(step, /repo=\$\(node -p "require\('\.\/packs\.json'\)\.repo"\)/)
  assert.match(step, /gh release download "\$tag" --repo "\$repo" --pattern "\$asset"/)
  assert.match(step, /sha256sum -c -/)
  assert.match(step, /GLADOFFICE_CONVERT_DIR=.*>> "\$GITHUB_ENV"/)
  assert.match(step, /GH_TOKEN: \$\{\{ github\.token \}\}/)
})

test('the manifest and the tarball are attested by their digests, and the manifest goes on the release only once that build is live', () => {
  assert.equal(MANIFEST_NAME, 'gladoffice-web-manifest.txt')
  // the web build's attestation waits for nothing of the CLI's: the web goes live first
  assert.match(provenance, /needs: \[gate, build\]\s+if: startsWith\(github\.ref, 'refs\/tags\/'\)/)
  assert.doesNotMatch(provenance, /gladoffice-cli/)
  assert.match(provenance, /permissions:\s+attestations: write\s+id-token: write\s+steps:/)
  assert.match(
    provenance,
    /uses: actions\/attest-build-provenance@[0-9a-f]{40} # v4\.\d+\.\d+\s+with:\s+subject-path: \|\s+gladoffice-web\.tar\.gz\s+gladoffice-web-manifest\.txt\n/,
  )
  // the npm tarballs in their own job, which only npm needs, and macOS's in one nothing needs
  assert.match(
    cliProvenance,
    /needs: \[gate, build, cli-native\]\s+if: startsWith\(github\.ref, 'refs\/tags\/'\)/,
  )
  assert.match(cliProvenance, /permissions:\s+attestations: write\s+id-token: write\s+steps:/)
  assert.match(
    cliProvenance,
    /uses: actions\/attest-build-provenance@[0-9a-f]{40} # v4\.\d+\.\d+\s+with:\s+subject-path: \|\s+gladoffice-cli\.tgz\s+gladoffice-no-macos\.tgz\s+gladoffice-cli-\*\.tgz\n/,
  )
  assert.match(cliProvenance, /pattern: gladoffice-cli-\{linux,win32\}-\*\s+merge-multiple: true/)
  assert.match(
    cliProvenanceMacos,
    /needs: \[gate, cli-native-macos\]\s+if: startsWith\(github\.ref, 'refs\/tags\/'\)/,
  )
  assert.match(
    cliProvenanceMacos,
    /pattern: gladoffice-cli-darwin-\*[\s\S]+attest-build-provenance@[0-9a-f]{40} [\s\S]+subject-path: gladoffice-cli-darwin-\*\.tgz\n/,
  )
  assert.ok(
    cliProvenance.indexOf('download-artifact') < cliProvenance.indexOf('attest-build-provenance'),
  )
  // the signing permission is in the three attesting jobs and the npm publish alone
  assert.equal(workflow.match(/id-token: write/g).length, 4)
  assert.doesNotMatch(build + onMain + deploy + publish, /id-token/)
  assert.doesNotMatch(
    cliProvenance + cliProvenanceMacos,
    /gh release|contents: write|actions\/checkout/,
  )
  // a refused or failed deploy, or a tag off main, never publishes a manifest of bytes that are
  // not live, nor replaces the manifest of the build that is (a rebuild of a deployed tag)
  assert.doesNotMatch(provenance, /gh release|contents: write/)
  assert.match(publish, /needs: \[gate, deploy\]\s+if: startsWith\(github\.ref, 'refs\/tags\/v'\)/)
  assert.match(publish, /permissions:\s+contents: write\s+steps:/)
  assert.equal(workflow.match(/contents: write/g).length, 1, 'only publish writes the release')
  assert.match(
    publish,
    /gh release upload "\$GITHUB_REF_NAME" gladoffice-web-manifest\.txt gladoffice-web-assets\.tar\.gz THIRD-PARTY-NOTICES\.txt --clobber/,
  )
  // a web release is never GitHub's latest: that stays the newest desktop release, whose
  // downloads and feeds it holds (the owner's release order, 2026-12-14: web first)
  assert.match(publish, /gh release create "\$GITHUB_REF_NAME" --latest=false /)
  assert.doesNotMatch(workflow, /--latest(?!=false)|gh release edit/)
  // the tarball is large: it stays the workflow's artifact and is not uploaded to the release
  assert.doesNotMatch(publish, /gh release upload[^\n]*gladoffice-web\.tar\.gz/)
  // neither builds anything nor checks anything out
  assert.doesNotMatch(provenance + publish, /actions\/checkout|bun |web-setup/)
  // a release the desktop workflow made first keeps its notes; this one writes the same note
  assert.match(
    publish,
    /Release suite skipped by owner \(the skip-release-suite input of this run\)\./,
  )
  assert.match(
    read('.github/workflows/desktop-release.yml'),
    /Release suite skipped by owner \(the skip-release-suite input of this run\)\./,
  )
})

test('the npm job publishes the attested CLI package after the deploy, with an OIDC token and no stored one', () => {
  assert.match(
    npm,
    /\n {2}npm:\s+needs: \[deploy, cli-provenance\]\s+if: startsWith\(github\.ref, 'refs\/tags\/v'\)/,
  )
  // npm's trusted publisher names this environment; it has no reviewers of its own
  assert.match(
    npm,
    /environment:\s+name: npm\s+url: https:\/\/www\.npmjs\.com\/package\/gladoffice/,
  )
  assert.match(npm, /permissions:\s+attestations: read\s+contents: read\s+id-token: write\s+steps:/)
  assert.doesNotMatch(
    npm,
    /secrets\.|NPM_TOKEN|NODE_AUTH_TOKEN|registry-url|: write(?<!id-token: write)/,
  )
  // the bytes the build packed and the provenance job attested, never a new pack
  assert.doesNotMatch(
    npm,
    /actions\/checkout|bun |web-setup|npm pack|npm ci|npm install(?! -g npm@)/,
  )
  const verify = stepOf(npm, 'Verify the attestation of the CLI packages')
  assert.match(
    verify,
    /for file in gladoffice-cli-\*\.tgz gladoffice-cli\.tgz gladoffice-no-macos\.tgz; do/,
  )
  assert.match(verify, /gh attestation verify "\$file" --repo "\$GITHUB_REPOSITORY"/)
  assert.match(
    verify,
    /--signer-workflow "\$GITHUB_REPOSITORY\/\.github\/workflows\/release-web\.yml"/,
  )
  assert.match(verify, /--source-ref "\$GITHUB_REF" --source-digest "\$GITHUB_SHA"/)
  // dist-tags over OIDC need npm 11.21.0, pinned exactly
  assert.match(npm, /run: npm install -g npm@11\.(2[1-9]|[3-9]\d)\.\d+\n/)
  const order = [
    'name: gladoffice-cli\n',
    'pattern: gladoffice-cli-*',
    'gh attestation verify',
    'npm install -g npm@',
    'npm publish "$file" --tag "${channel:-stable}" --access public --ignore-scripts',
    'npm dist-tag add "$name@$version" latest',
  ]
  order.forEach((text, i) => {
    assert.ok(npm.includes(text), text)
    if (i) assert.ok(npm.indexOf(order[i - 1]) < npm.indexOf(text), `${text} after ${order[i - 1]}`)
  })
})

test('the npm publish runs once per version under its channel, and latest moves only forward by semver', (t) => {
  // the step runs on ubuntu-latest only; under Git Bash on Windows GNU tar reads `D:\…` as a
  // remote host and the stub npm's PATH entry is not a POSIX list
  if (process.platform === 'win32') return t.skip('the publish step runs on Linux only')
  if (spawnSync('bash', ['-c', 'tar --version && sed --version'], { stdio: 'ignore' }).status !== 0)
    return t.skip('no bash, GNU tar and sed here')
  const script = scriptOf(stepOf(npm, 'Publish to npm'))
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-npm-publish-'))
  try {
    // an npm that knows the name@version pairs in PUBLISHED and the latest tag LATEST
    // (PLATFORM_LATEST for the platform packages, when set), and logs the rest
    writeFileSync(
      join(dir, 'npm'),
      [
        '#!/usr/bin/env bash',
        'if [ "$1" = view ]; then',
        '  case "$3" in',
        '    version) [[ " $PUBLISHED " == *" $2 "* ]] && echo "${2##*@}" && exit 0; echo E404 >&2; exit 1 ;;',
        '    dist-tags.latest) [[ "$2" == @gladoffice/* ]] && echo "${PLATFORM_LATEST:-$LATEST}" || echo "$LATEST"; exit 0 ;;',
        '  esac',
        '  exit 0',
        'fi',
        'echo "npm $*" >> calls.txt',
      ].join('\n'),
      { mode: 0o755 },
    )
    const keys = Object.keys(PLATFORMS)
    const names = [...keys.map((key) => `@gladoffice/cli-${key}`), 'gladoffice']
    const files = [...keys.map((key) => `gladoffice-cli-${key}.tgz`), 'gladoffice-cli.tgz']
    /** the seven tarballs at `version`; `edit` changes a package.json by its name */
    const pack = (version, edit = () => {}) =>
      names.forEach((name, i) => {
        const folder = join(dir, `pack-${i}`)
        rmSync(folder, { recursive: true, force: true })
        mkdirSync(join(folder, 'package'), { recursive: true })
        const manifest = { name, version }
        if (name === 'gladoffice')
          manifest.optionalDependencies = Object.fromEntries(
            names.slice(0, 6).map((n) => [n, version]),
          )
        edit(manifest)
        writeFileSync(join(folder, 'package/package.json'), JSON.stringify(manifest))
        spawnSync('tar', ['-czf', join(dir, files[i]), 'package'], { cwd: folder })
      })
    const run = (version, tag, published, latest, { edit, platformLatest = '' } = {}) => {
      rmSync(join(dir, 'calls.txt'), { force: true })
      pack(version, edit)
      const result = spawnSync('bash', ['-c', script], {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          GITHUB_REF_NAME: tag,
          MACOS: 'true',
          PUBLISHED: published,
          LATEST: latest,
          PLATFORM_LATEST: platformLatest,
        },
      })
      const log = join(dir, 'calls.txt')
      const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
      return { ...result, calls }
    }
    const everyone = (version) => names.map((name) => `${name}@${version}`).join(' ')
    const v = '1.0.0-alpha.0.dev.3'
    const publishAs = (i, tag) =>
      `npm publish ${files[i]} --tag ${tag} --access public --ignore-scripts`
    const toLatest = (i, version) => `npm dist-tag add ${names[i]}@${version} latest`
    /** the calls for all seven, platform packages first */
    const each = (fn) => names.flatMap((_, i) => fn(i))
    // first run: each published under its channel, platform packages first, latest moves to it,
    // past the placeholder each platform package was created with
    let result = run(v, `v${v}`, everyone('1.0.0-alpha.0'), '1.0.0-alpha.0', {
      platformLatest: '0.0.0-placeholder.0',
    })
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(
      result.calls,
      each((i) => [publishAs(i, 'alpha'), toLatest(i, v)]),
    )
    // a rerun after a publish whose latest step failed: no publish, latest again
    result = run(v, `v${v}`, everyone(v), '1.0.0-alpha.0')
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(
      result.calls,
      each((i) => [toLatest(i, v)]),
    )
    // a rerun after two platform packages went out: only the other five, then gladoffice
    result = run(v, `v${v}`, `${names[0]}@${v} ${names[1]}@${v}`, v)
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(
      result.calls,
      each((i) => (i < 2 ? [] : [publishAs(i, 'alpha')])),
    )
    // a rerun once latest is this version, or a newer one: nothing moves
    for (const latest of [v, '1.0.0-alpha.1']) {
      result = run(v, `v${v}`, everyone(v), latest)
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(result.calls, [], latest)
    }
    // a first publish out of order (dev.9 after dev.10): published, latest stays
    result = run('1.0.0-alpha.0.dev.9', 'v1.0.0-alpha.0.dev.9', everyone(v), '1.0.0-alpha.0.dev.10')
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(
      result.calls,
      each((i) => [publishAs(i, 'alpha')]),
    )
    // SemVer order: a release above its prereleases, numbers by value, beta above alpha
    for (const [version, latest] of [
      ['1.0.0', '1.0.0-beta.3'],
      ['1.0.0-alpha.0.dev.10', '1.0.0-alpha.0.dev.9'],
      ['1.0.0-beta.1', '1.0.0-alpha.12'],
      ['1.0.0-alpha.1', '1.0.0-alpha.0.dev.2'],
      ['1.0.1', '1.0.0'],
    ]) {
      result = run(version, `v${version}`, '', latest)
      const channel = version.includes('-') ? version.split('-')[1].split('.')[0] : 'stable'
      assert.deepEqual(
        result.calls,
        each((i) => [publishAs(i, channel), toLatest(i, version)]),
        version,
      )
    }
    result = run('1.0.0-beta.1', 'v1.0.0-beta.1', '', '1.0.0')
    assert.deepEqual(
      result.calls,
      each((i) => [publishAs(i, 'beta')]),
    )
    // nothing is published when one of the seven is not the tag's version, a platform package
    // has another name, or gladoffice does not name the six at its version
    const refused = [
      [
        {},
        'v1.0.0-alpha.1',
        /gladoffice-cli-linux-x64\.tgz is 1\.0\.0-alpha\.0\.dev\.3, the tag v1\.0\.0-alpha\.1/,
      ],
      [
        { edit: (p) => p.name === names[5] && (p.version = '1.0.0-alpha.0.dev.2') },
        `v${v}`,
        /gladoffice-cli-win32-arm64\.tgz is 1\.0\.0-alpha\.0\.dev\.2/,
      ],
      [
        { edit: (p) => p.name === names[2] && (p.name = '@gladoffice/cli-darwin-universal') },
        `v${v}`,
        /gladoffice-cli-darwin-x64\.tgz is not @gladoffice\/cli-darwin-x64/,
      ],
      [
        { edit: (p) => p.optionalDependencies && delete p.optionalDependencies[names[3]] },
        `v${v}`,
        /optionalDependencies of gladoffice are not the 6 platform packages at 1\.0\.0-alpha\.0\.dev\.3/,
      ],
      [
        { edit: (p) => p.optionalDependencies && (p.optionalDependencies[names[0]] = '^' + v) },
        `v${v}`,
        /optionalDependencies of gladoffice are not the 6 platform packages/,
      ],
    ]
    for (const [options, tag, message] of refused) {
      result = run(v, tag, '', '', options)
      assert.notEqual(result.status, 0, String(message))
      assert.match(result.stdout, message)
      assert.deepEqual(result.calls, [], String(message))
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('macOS never holds up the npm publish: without both packages, gladoffice goes out naming the other four', (t) => {
  // what npm waits for, through every needs: the Linux and Windows builds, never a macOS job, so
  // a red Linux or Windows build stops it and a red, cancelled or queued Mac does not
  const waitsFor = (name, seen = new Set()) => {
    const needs = new RegExp(`\\n {2}${name}:\\n(?: {4}#.*\\n)*(?: {4}if:.*\\n)? {4}needs: (.*)\\n`)
    for (const job of needs.exec(workflow)?.[1].match(/[\w-]+/g) ?? [])
      if (!seen.has(job)) waitsFor(job, seen.add(job))
    return seen
  }
  const waited = [...waitsFor('npm')]
  for (const job of ['deploy', 'build', 'cli-native', 'cli-provenance'])
    assert.ok(waited.includes(job), job)
  assert.deepEqual(
    waited.filter((job) => job.endsWith('-macos')),
    [],
  )
  assert.doesNotMatch(npm.slice(0, npm.indexOf('steps:')), /always\(\)|failure\(\)|cancelled\(\)/)

  // macOS has bash 3.2, without the steps' mapfile
  if (process.platform !== 'linux') return t.skip('the steps run on Linux only')
  if (
    spawnSync('bash', ['-c', 'tar --version && sha256sum --version'], { stdio: 'ignore' })
      .status !== 0
  )
    return t.skip('no bash, GNU tar and sha256sum here')
  const v = '1.0.0-alpha.0.dev.4'
  const all = Object.keys(PLATFORMS)
  const macs = all.filter((key) => key.startsWith('darwin-'))
  const nameOf = (key) => `@gladoffice/cli-${key}`
  const published = (keys, cli) =>
    [...keys.map((key) => `gladoffice-cli-${key}.tgz`), cli].map(
      (file) => `npm publish ${file} --tag alpha --access public --ignore-scripts`,
    )
  const without = published(OTHERS, 'gladoffice-no-macos.tgz')
  /**
   * The verify step, then the publish step with its output: `built` platforms have a tarball,
   * `attested` ones an attestation, `bad` ones an attestation that does not verify, `onNpm`
   * names are at this version already, and `api` is the lookup's error for the others.
   */
  const run = ({ built = all, attested = built, bad = [], onNpm = [], api = 'HTTP 404' }) => {
    const dir = mkdtempSync(join(tmpdir(), 'gladoffice-npm-macos-'))
    try {
      const pack = (file, manifest) => {
        const folder = join(dir, `${file}.d`)
        mkdirSync(join(folder, 'package'), { recursive: true })
        writeFileSync(join(folder, 'package/package.json'), JSON.stringify(manifest))
        spawnSync('tar', ['-czf', join(dir, file), 'package'], { cwd: folder })
        return createHash('sha256')
          .update(readFileSync(join(dir, file)))
          .digest('hex')
      }
      const hashes = Object.fromEntries(
        built.map((key) => [
          key,
          pack(`gladoffice-cli-${key}.tgz`, { name: nameOf(key), version: v }),
        ]),
      )
      for (const [file, keys] of [
        ['gladoffice-cli.tgz', all],
        ['gladoffice-no-macos.tgz', OTHERS],
      ])
        pack(file, {
          name: 'gladoffice',
          version: v,
          optionalDependencies: Object.fromEntries(keys.map((key) => [nameOf(key), v])),
        })
      const stub = (name, lines) =>
        writeFileSync(join(dir, name), ['#!/usr/bin/env bash', ...lines].join('\n'), {
          mode: 0o755,
        })
      // `gh api` as GitHub answers: the count, or the error's JSON on stdout and a status
      stub('gh', [
        'if [ "$1" = api ]; then',
        '  [[ " $ATTESTED " == *" ${2##*sha256:} "* ]] && echo 1 && exit 0',
        '  echo "{}"; echo "gh: $API_ERROR" >&2; exit 1',
        'fi',
        '[[ " $BAD " != *" $3 "* ]] || { echo "does not verify: $3" >&2; exit 1; }',
      ])
      stub('npm', [
        'if [ "$1" = view ]; then',
        '  case "$3" in',
        '    version) [[ " $PUBLISHED " == *" $2 "* ]] && echo "${2##*@}" && exit 0; exit 1 ;;',
        '    dist-tags.latest) echo "$LATEST" ;;',
        '  esac',
        '  exit 0',
        'fi',
        'echo "npm $*" >> calls.txt',
      ])
      const env = {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        GITHUB_REPOSITORY: 'gladoffice/gladoffice',
        GITHUB_REF: `refs/tags/v${v}`,
        GITHUB_REF_NAME: `v${v}`,
        GITHUB_SHA: 'abc',
        GITHUB_OUTPUT: join(dir, 'output.txt'),
        GITHUB_STEP_SUMMARY: join(dir, 'summary.txt'),
        ATTESTED: attested.map((key) => hashes[key]).join(' '),
        BAD: bad.map((key) => `gladoffice-cli-${key}.tgz`).join(' '),
        API_ERROR: api,
        PUBLISHED: onNpm.map((name) => `${name}@${v}`).join(' '),
        LATEST: v,
      }
      const text = (file) =>
        existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8').trim() : ''
      const step = (name, more) =>
        spawnSync('bash', ['-c', scriptOf(stepOf(npm, name))], {
          cwd: dir,
          encoding: 'utf8',
          env: { ...env, ...more },
        })
      let result = step('Verify the attestation of the CLI packages')
      if (result.status === 0)
        result = step('Publish to npm', { MACOS: /^macos=(.*)$/m.exec(text('output.txt'))?.[1] })
      return {
        status: result.status,
        output: result.stdout + result.stderr,
        calls: text('calls.txt').split('\n').filter(Boolean),
        summary: text('summary.txt'),
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  const green = run({})
  assert.equal(green.status, 0, green.output)
  assert.deepEqual(green.calls, published(all, 'gladoffice-cli.tgz'))
  assert.equal(green.summary, '')
  assert.doesNotMatch(green.output, /::warning::/)

  for (const [name, state] of Object.entries({
    'red or still queued': { built: OTHERS },
    'cancelled before the attestation': { attested: OTHERS },
    'one Mac of two built': { built: [...OTHERS, macs[0]], attested: OTHERS },
    'one Mac of two attested': { attested: [...OTHERS, macs[1]] },
  })) {
    const { status, output, calls, summary } = run(state)
    assert.equal(status, 0, `${name}: ${output}`)
    assert.deepEqual(calls, without, name)
    assert.match(output, /::warning::gladoffice \S+ has no macOS packages/, name)
    assert.match(summary, /on macOS it runs on WASM/, name)
  }

  // the Mac came later: that version's gladoffice does not name it, so it stays unpublished
  const rerun = run({ onNpm: [...OTHERS.map(nameOf), 'gladoffice'] })
  assert.equal(rerun.status, 0, rerun.output)
  assert.deepEqual(rerun.calls, [])
  assert.match(rerun.summary, /has no macOS packages/)
  // stopped before gladoffice went out: nothing names the four yet, so all six may still go
  const resumed = run({ onNpm: OTHERS.map(nameOf) })
  assert.deepEqual(resumed.calls, published(macs, 'gladoffice-cli.tgz'))

  // nothing goes out when an attestation does not verify, the lookup fails for another reason
  // than "none", or a Linux or Windows package is missing
  for (const [state, message] of [
    [{ bad: [macs[0]] }, /does not verify: gladoffice-cli-darwin-x64\.tgz/],
    [{ bad: [OTHERS[0]] }, /does not verify: gladoffice-cli-linux-x64\.tgz/],
    [{ attested: [], api: 'HTTP 503' }, /HTTP 503/],
    [{ built: all.filter((key) => key !== 'linux-arm64') }, /gladoffice-cli-linux-arm64\.tgz/],
    [{ built: all.filter((key) => key !== 'win32-x64') }, /gladoffice-cli-win32-x64\.tgz/],
  ]) {
    const { status, output, calls } = run(state)
    assert.notEqual(status, 0, String(message))
    assert.match(output, message)
    assert.deepEqual(calls, [], String(message))
  }
})

test("the CLI's platform packages come from cli-native.yml, one runner each, and go out before gladoffice", () => {
  // release-web builds all six beside the site build, macOS's in a job of its own; the push
  // tier builds Linux x64
  const built = [
    ...workflow.matchAll(
      /\n {2}(cli-native\S*):\s+needs: gate\s+if: \$\{\{ !failure\(\) && !cancelled\(\) \}\}\s+uses: \.\/\.github\/workflows\/cli-native\.yml\s+permissions:\s+contents: read\s+with:\s+platforms: (\S+)\n/g,
    ),
  ].map((m) => [m[1], m[2].split(',')])
  assert.deepEqual(built, [
    ['cli-native', OTHERS],
    ['cli-native-macos', Object.keys(PLATFORMS).filter((key) => key.startsWith('darwin-'))],
  ])
  assert.match(
    read('.github/workflows/ci.yml'),
    /\n {2}cli-native:\s+uses: \.\/\.github\/workflows\/cli-native\.yml\s+with:\s+platforms: linux-x64\n/,
  )
  // the npm job's order is platforms.json's, the platform packages before gladoffice
  const step = stepOf(npm, 'Publish to npm')
  assert.equal(/^\s*platforms="([^"]+)"$/m.exec(step)?.[1], Object.keys(PLATFORMS).join(' '))
  assert.match(step, /tarballs\+="\$cli"\n/)
  // the reusable workflow only reads, and builds what the spec names
  assert.match(cliNative, /^on:\n {2}workflow_call:\n[\s\S]*\n {2}workflow_dispatch:\n/m)
  assert.doesNotMatch(cliNative, /secrets\.|: write|id-token/)
  assert.match(cliNative, /runs-on: \$\{\{ matrix\.runner \}\}/)
  // the AVIF parity test's browser: Ubuntu on Arm is the one image without Chrome or Edge
  assert.match(
    cliNative,
    /browsers: \$\{\{ matrix\.key == 'linux-arm64' && 'chromium' \|\| '' \}\}/,
  )
  const order = [
    'uses: ./.github/actions/web-setup',
    'CHROME_PATH=$(node -p "require(\'playwright\').chromium.executablePath()")',
    'uses: ./.github/actions/wasm',
    'cargo build --release --locked --manifest-path apps/desktop/native/Cargo.toml -p gladoffice-cli-native --target ${{ matrix.target }}',
    'const addon = require(process.env.ADDON)',
    'GLADOFFICE_NATIVE_ADDON: ${{ env.ADDON }}',
    'run: bunx vitest run tests/native-addon.test.ts tests/native-parity.test.ts',
    'node apps/desktop/scripts/native-notices.mjs --manifest apps/desktop/native/cli/Cargo.toml',
    'node packages/cli/scripts/native-packages.mjs platform ${{ matrix.key }}',
    'npm pack ./.cache/cli-native/package',
    'name: gladoffice-cli-${{ matrix.key }}\n',
  ]
  order.forEach((text, i) => {
    assert.ok(cliNative.includes(text), text)
    if (i)
      assert.ok(
        cliNative.indexOf(order[i - 1]) < cliNative.indexOf(text),
        `${text} after ${order[i - 1]}`,
      )
  })
  // the WASM action pins the toolchain the notices take the standard library from
  assert.match(read('.github/actions/wasm/action.yml'), /toolchain: '1\.94\.0'/)
})

test("cli-native.yml's matrix is platforms.json, or the platforms a caller names", (t) => {
  if (spawnSync('bash', ['-c', 'true']).status !== 0) return t.skip('no bash here')
  const step = cliNative.slice(
    cliNative.indexOf('- name: The platforms'),
    cliNative.indexOf('\n  addon:'),
  )
  const script = step
    .slice(step.indexOf('run: |') + 'run: |'.length)
    .split('\n')
    .map((line) => line.slice(10))
    .join('\n')
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-cli-native-plan-'))
  try {
    mkdirSync(join(dir, 'packages/cli/native'), { recursive: true })
    writeFileSync(join(dir, 'packages/cli/native/platforms.json'), JSON.stringify(PLATFORMS))
    const plan = (platforms) => {
      writeFileSync(join(dir, 'out'), '')
      const result = spawnSync('bash', ['-c', script], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, PLATFORMS: platforms, GITHUB_OUTPUT: join(dir, 'out') },
      })
      const line = readFileSync(join(dir, 'out'), 'utf8').trim()
      return { ...result, matrix: line ? JSON.parse(line.replace(/^matrix=/, '')) : null }
    }
    const all = plan('')
    assert.equal(all.status, 0, all.stderr)
    assert.deepEqual(
      all.matrix.include,
      Object.entries(PLATFORMS).map(([key, { target, runner }]) => ({ key, target, runner })),
    )
    assert.deepEqual(
      plan('linux-x64,win32-arm64').matrix.include.map(({ key }) => key),
      ['linux-x64', 'win32-arm64'],
    )
    const unknown = plan('linux-riscv64')
    assert.notEqual(unknown.status, 0)
    assert.match(unknown.stderr, /no platform linux-riscv64 in platforms\.json/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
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

/** the folder:project pairs the deploy step uploads to, in order, and the Workers' wrangler files */
const targets = (step) => ({
  sites: /^\s*sites="([^"]+)"$/m.exec(step)?.[1].split(' '),
  configs: /^\s*configs="([^"]+)"$/m.exec(step)?.[1].split(' '),
})
const DEPLOY_STEP = 'Deploy the asset sites, then the four Workers'

test('the deploy job runs only for a v tag on main, in the production environment, one at a time', () => {
  // a tag whose commit is not in main's history fails before anyone is asked to approve
  assert.match(onMain, /\n {2}on-main:\s+if: startsWith\(github\.ref, 'refs\/tags\/v'\)/)
  assert.match(onMain, /permissions:\s+contents: read\s+steps:/)
  assert.match(onMain, /compare\/main\.\.\.\$GITHUB_SHA/)
  assert.match(onMain, /identical\|behind\)/)
  assert.match(onMain, /exit 1/)
  assert.match(
    deploy,
    /needs: \[provenance, on-main\]\s+if: startsWith\(github\.ref, 'refs\/tags\/v'\)/,
  )
  // the owner approves each deploy: the environment holds the reviewers and the secrets
  assert.match(deploy, /environment:\s+name: production\s+url: https:\/\/gladoffice\.com\//)
  assert.equal(workflow.match(/environment:\s+name: production/g).length, 1)
  // never two at once, across tags too, and a waiting deploy is never cancelled by a newer one
  assert.match(deploy, /concurrency:\s+group: production-deploy\s+cancel-in-progress: false/)
  // the job reads: no write permission, no signing
  assert.match(deploy, /permissions:\s+attestations: read\s+contents: read\s+steps:/)
  assert.doesNotMatch(deploy, /: write|id-token/)
})

test('the deploy job verifies the attestation and every file before it uploads anything, and runs nothing else', () => {
  // the tag's commit, without the token kept in git, and only the files the job runs
  const checkout = stepOf(deploy, 'Checkout')
  assert.match(checkout, /actions\/checkout@[0-9a-f]{40}/)
  assert.match(checkout, /persist-credentials: false/)
  assert.match(
    checkout,
    /sparse-checkout: \|\s+\/package\.json\s+\/tools\/release-manifest\.mjs\s+\/tools\/ci\/keep-earlier-releases\.sh\s+\/tools\/smoke-deploy\.mjs\s+\/packages\/templates\/scripts\/shards\.mjs\s+\/tools\/deploy\/package\.json\s+\/tools\/deploy\/bun\.lock\s+\/wrangler\.toml\s+\/wrangler\.styles\.toml\s+\/wrangler\.help\.toml\s+\/wrangler\.docs\.toml\s+sparse-checkout-cone-mode: false/,
  )
  // no cache, no build, and one install: wrangler from its own lockfile, without package
  // scripts, in a step that has no token
  const install = stepOf(deploy, 'Wrangler from its lockfile')
  assert.match(install, /run: bun install --cwd tools\/deploy --frozen-lockfile --ignore-scripts$/m)
  assert.doesNotMatch(install, /secrets\.|CLOUDFLARE/)
  assert.doesNotMatch(
    deploy.replace(install, ''),
    /bun install|bun run|bunx|npm |npx|web-setup|actions\/cache|build:/,
  )
  const order = [
    '- name: Checkout',
    'actions/setup-node@',
    'oven-sh/setup-bun@',
    'bun install --cwd tools/deploy',
    'actions/download-artifact@',
    'gh attestation verify',
    'tar -xzf gladoffice-web.tar.gz',
    'node tools/release-manifest.mjs --check . --manifest gladoffice-web-manifest.txt',
    'bash tools/ci/keep-earlier-releases.sh',
    'pages deploy',
    '$wrangler deploy',
    'node tools/release-manifest.mjs --check https://',
    'node tools/smoke-deploy.mjs --only content-site-headers',
  ]
  order.forEach((text, i) => {
    assert.ok(deploy.includes(text), text)
    if (i)
      assert.ok(
        deploy.indexOf(order[i - 1]) < deploy.indexOf(text),
        `${text} after ${order[i - 1]}`,
      )
  })
  // the tarball and the manifest are both verified, as built by this workflow from this tag
  const verify = stepOf(deploy, 'Verify the attestation of the tarball and the manifest')
  assert.match(verify, /for file in gladoffice-web\.tar\.gz gladoffice-web-manifest\.txt/)
  assert.match(verify, /--repo "\$GITHUB_REPOSITORY"/)
  assert.match(
    verify,
    /--signer-workflow "\$GITHUB_REPOSITORY\/\.github\/workflows\/release-web\.yml"/,
  )
  assert.match(verify, /--source-ref "\$GITHUB_REF"/)
  assert.match(verify, /--source-digest "\$GITHUB_SHA"/)
  // every folder must be there before the first upload: a half deploy is the worst case
  const step = stepOf(deploy, DEPLOY_STEP)
  assert.ok(step.indexOf('test -d') < step.indexOf('pages deploy'))
})

test("the Cloudflare secrets reach only the deploy step, and the targets follow the runbook's order", () => {
  assert.equal(workflow.match(/secrets\./g).length, 2)
  const step = stepOf(deploy, DEPLOY_STEP)
  assert.match(step, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/)
  assert.match(step, /CLOUDFLARE_ACCOUNT_ID: \$\{\{ secrets\.CLOUDFLARE_ACCOUNT_ID \}\}/)
  assert.doesNotMatch(workflow.replace(step, ''), /CLOUDFLARE_(API_TOKEN|ACCOUNT_ID)/)

  // docs/deploy-cloudflare.md, step 6: the asset sites in this order, each before the main site
  const runbook = read('docs/deploy-cloudflare.md')
  const order = runbook.slice(
    runbook.indexOf('must exist first:'),
    runbook.indexOf('Create the Pages projects'),
  )
  const subdomains = [...order.matchAll(/`([a-z0-9]+)`/g)].map((match) => match[1])
  assert.equal(subdomains.length, 9)
  const folderOf = (subdomain) =>
    Object.entries(SITES).find(
      ([, url]) => new URL(url).host === `${subdomain}.gladoffice.com`,
    )?.[0]
  const { sites, configs } = targets(step)
  assert.deepEqual(
    sites,
    subdomains.map((subdomain) => `${folderOf(subdomain)}:gladoffice-${subdomain}`),
  )
  // step 8: the style site's Worker, the Help site's, the docs', then the app's, as `bun run deploy`
  assert.match(
    runbook.replace(/\s+/g, ' '),
    /deploys `wrangler\.styles\.toml`, `wrangler\.help\.toml`, `wrangler\.docs\.toml` and `wrangler\.toml`, in that order/,
  )
  assert.deepEqual(configs, [
    'wrangler.styles.toml',
    'wrangler.help.toml',
    'wrangler.docs.toml',
    'wrangler.toml',
  ])
  // a Pages upload of a tag has no branch: it must say `main`, or it is only a preview
  assert.match(step, /pages deploy "\$\{site%%:\*\}" --project-name "\$\{site#\*:\}" --branch main/)
  // the owner creates the projects (step 6, 1) under these names, and the setup lists them
  for (const [, project] of sites.map((site) => site.split(':')))
    assert.ok(runbook.includes(`\`${project}\``), `${project} is named in the runbook`)
})

const KEEP = 'Keep the files of earlier releases'

test('the files of earlier releases are kept: a step without a secret, between the check of the build and the uploads', () => {
  const step = stepOf(deploy, KEEP)
  assert.match(step, /run: bash tools\/ci\/keep-earlier-releases\.sh "\$GITHUB_REF_NAME"/)
  assert.doesNotMatch(step, /secrets\.|continue-on-error|\bif: /)
  assert.ok(deploy.indexOf(step) > deploy.indexOf('--check . --manifest'))
  assert.ok(deploy.indexOf(step) < deploy.indexOf(`- name: ${DEPLOY_STEP}`))
  assert.ok(SITES['dist-usercontent'], 'the content pages have a site to fetch from')
  // the live release's files are read back after the deploy
  assert.match(
    stepOf(deploy, 'The live sites match the manifest'),
    /--check https:\/\/gladoffice\.com\/ --manifest gladoffice-kept-manifest\.txt/,
  )
  // each release that goes live leaves its own for the later ones
  assert.match(publish, /tar -czf gladoffice-web-assets\.tar\.gz dist\/assets\n/)
})

test('a deploy puts back the hashed files of the last ten releases that went live, each checked against its manifest', (t) => {
  // macOS has bash 3.2, where an empty array is an unbound variable
  if (process.platform !== 'linux') return t.skip('the deploy job runs on Linux only')
  const script = join(ROOT, 'tools/ci/keep-earlier-releases.sh')
  /**
   * runs the step where this build is app.new.js; `releases` (newest first) maps a tag to its
   * files, `archive` and `other` say what its archive holds instead; a gh in PATH answers from them
   */
  const run = (releases, { fail = '', site = {} } = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'gladoffice-keep-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const put = (path, text) => {
      mkdirSync(join(dir, path, '..'), { recursive: true })
      writeFileSync(join(dir, path), text)
    }
    cpSync(join(ROOT, 'tools/release-manifest.mjs'), join(dir, 'tools/release-manifest.mjs'))
    put('dist/assets/app.new.js', 'new')
    put('dist/assets/shared.js', 'shared')
    for (const [tag, { files, archive = files, manifest = true }] of Object.entries(releases)) {
      put(`gh/${tag}/other.txt`, '')
      if (archive) {
        for (const [name, text] of Object.entries(archive))
          put(`pack-${tag}/dist/assets/${name}`, text)
        spawnSync('tar', ['-czf', join(dir, `gh/${tag}/gladoffice-web-assets.tar.gz`), 'dist'], {
          cwd: join(dir, `pack-${tag}`),
        })
      }
      if (!manifest) continue
      const lines = Object.entries({ ...files, '../index.html': 'page' }).map(([name, text]) => {
        const path = name.startsWith('../') ? `dist/${name.slice(3)}` : `dist/assets/${name}`
        return `${createHash('sha256').update(text).digest('hex')}  ${path}\n`
      })
      put(
        `gh/${tag}/gladoffice-web-manifest.txt`,
        lines.sort((x, y) => (x.slice(66) < y.slice(66) ? -1 : 1)).join(''),
      )
    }
    put(
      'site.mjs',
      `const site = ${JSON.stringify(site)}
      globalThis.fetch = async (url) => {
        const body = site[url.replace('https://gladoffice.com/assets/', '')]
        return new Response(body ?? 'no', { status: body ? 200 : 404 })
      }`,
    )
    put('gh/tags', Object.keys(releases).join('\n'))
    writeFileSync(
      join(dir, 'gh/gh'),
      [
        '#!/usr/bin/env bash',
        'here=$(dirname "$0")',
        '[ "$2" != "$FAIL" ] || { echo "HTTP 502" >&2; exit 1; }',
        'case "$2" in',
        '  list) cat "$here/tags" ;;',
        '  view) ls "$here/$3" ;;',
        '  download) cp "$here/$3/$5" "$7/" ;;',
        // each manifest is held to its own release's tag: another release's does not verify
        '  verify) [[ " $* " == *" --source-ref refs/tags/$(basename "$(dirname "$3")") "* ]] ;;',
        'esac',
      ].join('\n'),
      { mode: 0o755 },
    )
    const result = spawnSync('bash', [script, 'v9'], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${join(dir, 'gh')}:${process.env.PATH}`,
        GITHUB_REPOSITORY: 'gladoffice/gladoffice',
        FAIL: fail,
        NODE_OPTIONS: `--import=${join(dir, 'site.mjs')}`,
      },
    })
    const names = readdirSync(join(dir, 'dist/assets')).sort()
    const read = (name) => readFileSync(join(dir, 'dist/assets', name), 'utf8')
    return { ...result, dir, names, read }
  }

  const two = run({
    v8: { files: { 'app.8.js': 'eight', 'shared.js': 'shared' } },
    // built, never deployed: no manifest
    v7: { files: { 'app.7.js': 'seven' }, manifest: false },
    v6: { files: { 'app.6.js': 'six', 'shared.js': 'not the same' } },
  })
  assert.equal(two.status, 0, two.stderr)
  assert.deepEqual(two.names, ['app.6.js', 'app.8.js', 'app.new.js', 'shared.js'])
  assert.equal(two.read('app.6.js'), 'six')
  // one name with other content: this build's file stays, and the log names it
  assert.equal(two.read('shared.js'), 'shared')
  assert.match(two.stdout, /OTHER CONTENT dist\/assets\/shared\.js/)
  // the list the live site is checked against after the deploy holds the kept files too
  assert.match(
    readFileSync(join(two.dir, 'gladoffice-kept-manifest.txt'), 'utf8'),
    /dist\/assets\/app\.6\.js\n/,
  )

  const many = run(
    Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`v1.${50 - i}`, { files: { [`f${i}.js`]: `${i}` } }]),
    ),
  )
  assert.equal(many.status, 0, many.stderr)
  assert.equal(many.names.filter((name) => /^f\d/.test(name)).length, 10)
  assert.ok(!many.names.includes('f10.js'))

  // a changed or missing file: the step fails before anything is uploaded, and names it
  const files = { 'app.8.js': 'eight', 'b.8.js': 'b' }
  const changed = run({ v8: { files, archive: { ...files, 'b.8.js': 'tampered' } } })
  assert.notEqual(changed.status, 0)
  assert.match(changed.stderr, /b\.8\.js is not the file/)
  assert.deepEqual(changed.names, ['app.new.js', 'shared.js'])
  const partial = run({ v8: { files, archive: { 'app.8.js': 'eight' } } })
  assert.notEqual(partial.status, 0)
  assert.match(partial.stderr, /dist\/assets\/b\.8\.js is not in /)

  // no archive: the live site has the files, and one that nobody has any more is only named
  const live = run({ v8: { files, archive: null } }, { site: { 'app.8.js': 'eight' } })
  assert.equal(live.status, 0, live.stderr)
  assert.deepEqual(live.names, ['app.8.js', 'app.new.js', 'shared.js'])
  assert.match(live.stdout, /NOT ON THE SITE dist\/assets\/b\.8\.js/)
  assert.match(live.stdout, /::warning::1 files of v8 are gone/)

  // a lookup that fails stops the deploy; one that finds no release has nothing to keep
  for (const fail of ['list', 'view', 'verify', 'download']) {
    const result = run({ v8: { files } }, { fail })
    assert.notEqual(result.status, 0, `a failed gh ${fail} fails the step`)
    assert.doesNotMatch(result.stdout, /nothing to keep/)
  }
  const none = run({ v7: { files, manifest: false } })
  assert.equal(none.status, 0, none.stderr)
  assert.match(none.stdout, /no earlier release with a web manifest/)
})

test('the live sites are checked after the deploy against the manifest, and a mismatch fails the job', () => {
  const step = stepOf(deploy, 'The live sites match the manifest')
  const hosts = [...step.matchAll(/https:\/\/[a-z0-9.]+\//g)].map((match) => match[0])
  assert.deepEqual([...new Set(hosts)].sort(), [...new Set(Object.values(SITES))].sort())
  assert.match(step, /--manifest gladoffice-web-manifest\.txt/)
  // a few seconds for the sites to answer with the new files everywhere, then it is a failure
  assert.match(step, /for attempt in 1 2 3/)
  assert.match(step, /sleep 30/)
  assert.match(step, /::error::[^\n]*\n\s+exit 1/)
})

test('the live content pages are checked last, and a page the app cannot frame fails the job', (t) => {
  const step = stepOf(deploy, 'The app can frame the live content pages')
  assert.match(step, /for attempt in 1 2 3/)
  assert.match(step, /::error::[^\n]*\n\s+exit 1/)
  // no `if:` or `continue-on-error`: it runs only after a match, and its failure is the job's
  assert.doesNotMatch(step, /\bif: |continue-on-error/)
  assert.ok(deploy.trimEnd().endsWith(step.trimEnd()))
  // the script starts with only the files this job checks out
  const listed = /sparse-checkout: \|\n([\s\S]*?)\n\s+sparse-checkout-cone-mode/.exec(deploy)[1]
  const root = mkdtempSync(join(tmpdir(), 'release-smoke-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const file of listed.split('\n').map((line) => line.trim().slice(1)))
    cpSync(join(ROOT, file), join(root, file))
  const run = spawnSync(process.execPath, ['tools/smoke-deploy.mjs', '--help'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('the workflow and the root deploy scripts run the same wrangler, locked with its dependencies', () => {
  const binary = 'node tools/deploy/node_modules/wrangler/bin/wrangler.js'
  const install = 'bun install --cwd tools/deploy --frozen-lockfile --ignore-scripts'
  assert.ok(workflow.includes(`wrangler="${binary}"`))
  assert.doesNotMatch(workflow, /bunx wrangler|npx wrangler/)
  const { scripts } = JSON.parse(read('package.json'))
  assert.equal(scripts.wrangler, `${install} && ${binary}`)
  const deploys = Object.entries(scripts).filter(([name]) => /^deploy(:|$)/.test(name))
  assert.ok(deploys.length >= 5)
  for (const [name, script] of deploys) {
    assert.match(script, /bun run wrangler deploy -c /, name)
    assert.doesNotMatch(script, /bunx|npx/, name)
  }
  // an exact version, and a lockfile that holds wrangler's whole tree with hashes
  const tools = JSON.parse(read('tools/deploy/package.json'))
  assert.match(tools.dependencies.wrangler, /^\d+\.\d+\.\d+$/)
  const lock = read('tools/deploy/bun.lock')
  assert.ok(lock.includes(`"wrangler@${tools.dependencies.wrangler}"`))
  assert.ok((lock.match(/"sha512-/g) ?? []).length > 50, 'every package has its hash')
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

test('every workflow reads only by default; a job asks for more where it writes', () => {
  for (const name of readdirSync(join(ROOT, '.github/workflows')))
    assert.match(
      read(`.github/workflows/${name}`),
      /^permissions:\n {2}contents: read\n(?!\s{2}\S)/m,
      name,
    )
})

test('the advisory scan only reports, with a scanner pinned by version and checksum', () => {
  const scan = read('.github/workflows/advisories.yml')
  assert.match(scan, /^on:\n {2}schedule:\n {4}- cron: '[^']+'\n {2}workflow_dispatch:\n\n/m)
  assert.match(scan, /OSV_SCANNER_VERSION: v\d+\.\d+\.\d+\n/)
  assert.match(scan, /OSV_SCANNER_SHA256: [0-9a-f]{64}\n/)
  assert.match(scan, /sha256sum -c -/)
  // a finding (exit 1) is a warning; only a scan that did not run fails
  assert.match(scan, /if \[ "\$status" -gt 1 \]; then/)
  assert.doesNotMatch(scan, /secrets\.|: write/)
  // Dependabot: GitHub Actions only, security updates only
  const dependabot = read('.github/dependabot.yml')
  assert.deepEqual(
    [...dependabot.matchAll(/package-ecosystem: (\S+)/g)].map((match) => match[1]),
    ['github-actions'],
  )
  assert.match(dependabot, /open-pull-requests-limit: 0/)
})

test('every advisory the scan ignores has a reason and an expiry, and both scans read the list', () => {
  const scan = read('.github/workflows/advisories.yml')
  const runs = [...scan.matchAll(/"\$RUNNER_TEMP\/osv-scanner" scan source [^\n]*/g)]
  assert.equal(runs.length, 2)
  for (const [run] of runs) assert.match(run, / --config osv-scanner\.toml /)
  // osv-scanner reads a config beside each lockfile only, so the nested ones need --config
  const entries = read('osv-scanner.toml').split('[[IgnoredVulns]]').slice(1)
  assert.ok(entries.length > 0)
  const ids = new Set()
  for (const entry of entries) {
    const id = entry.match(/^id = "([A-Z]+-[\w-]+)"$/m)?.[1]
    assert.ok(id, entry)
    assert.ok(!ids.has(id), `${id} is listed twice`)
    ids.add(id)
    // effectiveUntil: osv-scanner 2.7 reads ignoreUntil only as a deprecated spelling
    assert.match(entry, /^effectiveUntil = \d{4}-\d{2}-\d{2}$/m, id)
    assert.match(entry, /^reason = "[^"]{20,}"$/m, id)
  }
})
