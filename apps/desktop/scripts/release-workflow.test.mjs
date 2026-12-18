// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const workflow = read('../../../.github/workflows/desktop-release.yml')
const converter = JSON.parse(read('../converter.json'))
const plan = workflow.slice(workflow.indexOf('\n  plan:'), workflow.indexOf('\n  gate:'))
const pkg = workflow.slice(workflow.indexOf('\n  package:'), workflow.indexOf('\n  updates:'))
const updates = workflow.slice(workflow.indexOf('\n  updates:'))
const before = (text, a, b) => {
  const [i, j] = [text.indexOf(a), text.indexOf(b)]
  assert.ok(i >= 0, `missing ${a}`)
  assert.ok(j >= 0, `missing ${b}`)
  assert.ok(i < j, `${a} comes before ${b}`)
}
/** the text of one step of a job, from its `- name:` line to the next step */
const stepOf = (job, name) => {
  const start = job.indexOf(`- name: ${name}`)
  assert.ok(start >= 0, `a step named ${name}`)
  const next = job.indexOf('\n      - ', start + 1)
  return job.slice(start, next < 0 ? undefined : next)
}

test('a web tag starts no desktop job: the owner runs the desktop release by hand on a tag, Linux by default', () => {
  // the owner's release order, 2026-12-14: web first, then Linux, then Windows and macOS
  assert.doesNotMatch(workflow, /^\s+push:/m)
  assert.doesNotMatch(workflow, /tags: \['v\*'\]/)
  assert.match(
    workflow,
    /on:\s+workflow_dispatch:\s+inputs:\s+systems:[^\n]*\n[^\n]*\n\s+type: choice\s+options: \[linux, windows, 'linux,windows'\]\s+default: linux/,
  )
  // the matrix holds the systems asked for, and nothing else
  assert.match(pkg, /needs: \[plan, gate\]/)
  assert.match(pkg, /matrix: \$\{\{ fromJSON\(needs\.plan\.outputs\.matrix\) \}\}/)
  assert.match(plan, /SYSTEMS: \$\{\{ inputs\.systems \}\}/)
  // only a version tag is gated and published; a branch run builds check packages
  assert.match(
    workflow,
    /\n {2}gate:\s+if: startsWith\(github\.ref, 'refs\/tags\/v'\)\s+uses: \.\/\.github\/workflows\/release-gate\.yml/,
  )
  assert.match(updates, /if: startsWith\(github\.ref, 'refs\/tags\/v'\)/)
  // the web release is never GitHub's latest, so latest stays a desktop release
  const web = read('../../../.github/workflows/release-web.yml')
  assert.match(web, /on:\s+push:\s+tags: \['v\*'\]/)
  assert.match(web, /gh release create "\$GITHUB_REF_NAME" --latest=false /)
  assert.doesNotMatch(web, /--latest(?!=false)|gh release edit/)
})

test("the plan turns the systems input into the package jobs' matrix", (t) => {
  const script = /run: \|\n([\s\S]*)$/.exec(stepOf(plan, 'Systems'))?.[1]
  assert.ok(script, 'the plan step has a script')
  if (spawnSync('bash', ['-c', 'true']).status !== 0) return t.skip('no bash here')
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-desktop-plan-'))
  try {
    const run = (systems, ref = 'refs/tags/v1.0.0-alpha.1') => {
      const output = join(dir, `output-${systems.replace(/\W/g, '_')}-${ref.length}`)
      const result = spawnSync('bash', ['-c', script.replace(/^ {10}/gm, '')], {
        encoding: 'utf8',
        env: { ...process.env, SYSTEMS: systems, REF: ref, GITHUB_OUTPUT: output },
      })
      if (result.status !== 0) return null
      const line = readFileSync(output, 'utf8').trim()
      assert.match(line, /^matrix=/)
      return JSON.parse(line.slice('matrix='.length)).include
    }
    assert.deepEqual(run('linux'), [
      { system: 'linux', os: 'ubuntu-22.04', package: '--linux deb,AppImage' },
    ])
    // Windows is released only signed, and the workflow has no Authenticode step yet: a tag
    // refuses it, a branch run builds a check package (Codex review, 2026-12-14)
    assert.equal(run('windows'), null)
    assert.equal(run('linux,windows'), null)
    const branch = 'refs/heads/next'
    assert.deepEqual(
      run('windows', branch).map(({ system, os, package: p }) => [system, os, p]),
      [['windows', 'windows-latest', '--win']],
    )
    assert.deepEqual(
      run('linux,windows', branch).map(({ system }) => system),
      ['linux', 'windows'],
    )
    assert.equal(run('macos'), null, 'no macOS job yet')
    assert.equal(run(''), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the release workflow builds Linux and Windows with electron-builder', () => {
  assert.match(
    plan,
    /linux\) include\+=\('\{"system":"linux","os":"ubuntu-22\.04","package":"--linux deb,AppImage"\}'\)/,
  )
  assert.match(
    plan,
    /include\+=\('\{"system":"windows","os":"windows-latest","package":"--win"\}'\)/,
  )
  // macOS is not in the workflow until it is signed; the .rpm and the Flatpak are Beta
  assert.doesNotMatch(plan + pkg, /macos|--mac|rpm|flatpak/i)
  assert.doesNotMatch(workflow, /tauri (build|signer)|tauri-driver|webkit2gtk|gstreamer|TAURI_/i)
  // bun installs without lifecycle scripts, so Electron's own download runs by hand
  before(pkg, 'node node_modules/electron/install.js', 'scripts/package.mjs')
  // the converter is downloaded, checked against its pin and handed to the web build
  assert.match(pkg, /converter\.json/)
  // from the build-file repository, like the packs (packs.json "repo")
  assert.match(pkg, /repo=\$\(node -p "require\('\.\/packs\.json'\)\.repo"\)/)
  assert.match(pkg, /gh release download "\$tag" --repo "\$repo" --pattern "\$asset"/)
  assert.match(pkg, /sha256sum -c/)
  before(pkg, 'GLADOFFICE_CONVERT_DIR=', 'scripts/app-web.mjs --desktop')
  before(pkg, 'scripts/app-web.mjs --desktop', 'scripts/package.mjs')
  // the addon and the engine, and the libraries the packages carry
  before(pkg, '-p gladoffice-desktop-node -p gladoffice-desktop-core', 'scripts/package.mjs')
  for (const library of ['onnxruntime', 'tesseract'])
    before(pkg, `.cache/desktop-libraries/${library}`, 'scripts/package.mjs')
  assert.match(
    pkg,
    /node apps\/desktop\/scripts\/package\.mjs --out \.cache\/desktop-out \$\{\{ matrix\.package \}\} --libraries \.cache\/desktop-libraries/,
  )
  before(pkg, 'scripts/package.mjs', 'verify-deb.mjs')
  before(pkg, 'verify-deb.mjs', 'release-assets.mjs')
  before(pkg, 'release-assets.mjs', 'name: gladoffice-desktop-${{ runner.os }}')
  // latest/download links skip prereleases
  assert.doesNotMatch(workflow, /--prerelease/)
  // no code signing step yet: Windows is released only once it has one
  assert.doesNotMatch(workflow, /APPLE_CERTIFICATE|CSC_LINK|signtool/)
  assert.match(converter.tag, /^assets-\d{8}$/)
  assert.match(converter.asset, /^convert-\d{8}\.tar\.gz$/)
  assert.match(converter.sha256, /^[0-9a-f]{64}$/)
})

test('the .deb keeps its debconf question, the apt install and the signed apt repository', () => {
  // package.mjs gives the .deb its question (deb-apt-source.mjs); verify-deb reads the result
  assert.match(
    pkg,
    /verify-deb\.mjs \.cache\/desktop-out\/GladOffice-linux-amd64\.deb --native-licenses \.cache\/desktop-out\/stage\/resources\/licenses/,
  )
  // the question takes its default when the package is installed for the smoke
  assert.match(
    pkg,
    /sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \.\/release-assets\/GladOffice-linux-amd64\.deb/,
  )
  const apt = stepOf(updates, 'Apt repository')
  // only a run that built Linux has a .deb to put in it
  assert.match(apt, /if: contains\(format\(',\{0\},', inputs\.systems\), ',linux,'\)/)
  assert.match(apt, /APT_GPG_PRIVATE_KEY: \$\{\{ secrets\.APT_GPG_PRIVATE_KEY \}\}/)
  assert.match(apt, /apt-repo\.mjs release-assets\/GladOffice-linux-amd64\.deb/)
  assert.match(updates, /name: gladoffice-apt-repository\s+path: dist-apt/)
  assert.doesNotMatch(read('../electron-builder.json'), /PRIVATE|untrusted comment/)
})

test('a release publishes SHA256SUMS over its final assets, after the signing', () => {
  // supply-chain audit, 2026-12-11: the packages, their signatures and the feeds, always signed
  const sums = stepOf(updates, 'Checksums')
  assert.match(sums, /sha256sum GladOffice-\* latest\*\.yml > SHA256SUMS/)
  assert.doesNotMatch(updates, /sha256sum GladOffice-\* > SHA256SUMS|SHA256SUMS --clobber/)
  before(updates, 'release-assets/latest*.yml --clobber', 'sha256sum GladOffice-*')
  // signed with the updater key and checked against the app's public key before it goes up
  assert.match(sums, /node \.\.\/apps\/desktop\/scripts\/release-assets\.mjs --sign \. SHA256SUMS/)
  assert.match(
    sums,
    /minisign -V -P "\$\(node \.\.\/apps\/desktop\/scripts\/release-assets\.mjs --app-key\)" -m SHA256SUMS -x SHA256SUMS\.minisig/,
  )
  assert.match(
    sums,
    /gh release upload "\$GITHUB_REF_NAME" SHA256SUMS SHA256SUMS\.minisig --clobber/,
  )
  before(sums, 'latest*.yml > SHA256SUMS', '--sign . SHA256SUMS')
  before(sums, '--sign . SHA256SUMS', '-m SHA256SUMS -x SHA256SUMS.minisig')
  before(sums, '-m SHA256SUMS -x SHA256SUMS.minisig', 'SHA256SUMS SHA256SUMS.minisig --clobber')
})

test('a system an earlier run released on the tag keeps its lines only after the earlier signed SHA256SUMS vouches for its files (Codex review, 2026-12-14)', () => {
  const earlier = stepOf(updates, 'Earlier systems on this release')
  // a system is published once per tag
  assert.match(earlier, /for feed in latest\*\.yml; do/)
  assert.match(earlier, /each system is released once per tag/)
  // the earlier SHA256SUMS is checked against the app's public key, then each file against it
  assert.match(
    earlier,
    /gh release download "\$GITHUB_REF_NAME" --dir "\$RUNNER_TEMP\/earlier" --pattern SHA256SUMS --pattern SHA256SUMS\.minisig/,
  )
  before(earlier, '--pattern SHA256SUMS.minisig', 'minisign -V')
  before(earlier, 'minisign -V', 'gh release download "$GITHUB_REF_NAME" --pattern "$name"')
  before(earlier, '--pattern "$name"', 'sha256sum -c')
  assert.match(earlier, /not in its signed SHA256SUMS/)
  assert.doesNotMatch(updates, /--skip-existing/)
  before(updates, '- name: Earlier systems on this release', '- name: Checksums')
})

test("the earlier systems' step, run against a fake release: vouched files come back, a changed one or a second run of a system stops it", (t) => {
  const script = /run: \|\n([\s\S]*)$/.exec(stepOf(updates, 'Earlier systems on this release'))?.[1]
  assert.ok(script)
  if (spawnSync('bash', ['-c', 'sha256sum --version']).status !== 0)
    return t.skip('no bash or sha256sum here')
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-desktop-earlier-'))
  try {
    const file = (path, text, mode) => {
      mkdirSync(join(dir, path, '..'), { recursive: true })
      writeFileSync(join(dir, path), text)
      if (mode) chmodSync(join(dir, path), mode)
    }
    // the release on GitHub: a Windows run's files and its SHA256SUMS (the fake minisign
    // accepts a signature that reads "good")
    file('remote/GladOffice-windows-x64-setup.exe', 'installer\n')
    file('remote/GladOffice-windows-x64-setup.exe.minisig', 'signature\n')
    file('remote/latest.yml', 'feed\n')
    spawnSync('bash', ['-c', 'sha256sum GladOffice-* latest.yml > SHA256SUMS'], {
      cwd: join(dir, 'remote'),
    })
    file('remote/SHA256SUMS.minisig', 'good\n')
    file(
      'bin/gh',
      `#!/bin/bash
remote="${join(dir, 'remote')}"
if [ "$1 $2" = "release view" ]; then ls "$remote"; exit 0; fi
if [ "$1 $2" = "release download" ]; then
  shift 3; to=.; names=()
  while [ $# -gt 0 ]; do
    case "$1" in --dir) to="$2"; shift 2 ;; --pattern) names+=("$2"); shift 2 ;; *) shift ;; esac
  done
  for name in "\${names[@]}"; do cp "$remote/$name" "$to/"; done
  exit 0
fi
exit 1
`,
      0o755,
    )
    file('bin/minisign', '#!/bin/bash\n[ "$(cat "${@: -1}")" = good ]\n', 0o755)
    file('job/apps/desktop/scripts/release-assets.mjs', '')
    // this run: Linux
    file('job/release-assets/GladOffice-linux-x86_64.AppImage', 'appimage\n')
    file('job/release-assets/latest-linux.yml', 'linux feed\n')
    const run = () => {
      rmSync(join(dir, 'temp'), { recursive: true, force: true })
      mkdirSync(join(dir, 'temp'))
      return spawnSync('bash', ['-c', script.replace(/^ {10}/gm, '')], {
        cwd: join(dir, 'job'),
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
          GITHUB_REF_NAME: 'v1.0.0-alpha.2',
          RUNNER_TEMP: join(dir, 'temp'),
        },
      })
    }
    const vouched = run()
    assert.equal(vouched.status, 0, vouched.stderr)
    assert.equal(
      readFileSync(join(dir, 'job/release-assets/latest.yml'), 'utf8'),
      'feed\n',
      'the earlier feed came back',
    )
    // a file changed on the release since its run signed SHA256SUMS
    rmSync(join(dir, 'job/release-assets/latest.yml'))
    file('remote/latest.yml', 'another feed\n')
    assert.notEqual(run().status, 0)
    file('remote/latest.yml', 'feed\n')
    // a SHA256SUMS whose signature does not verify
    rmSync(join(dir, 'job/release-assets/latest.yml'))
    file('remote/SHA256SUMS.minisig', 'bad\n')
    assert.notEqual(run().status, 0)
    file('remote/SHA256SUMS.minisig', 'good\n')
    // Linux again on a tag that already has it
    file('remote/latest-linux.yml', 'linux feed\n')
    const again = run()
    assert.notEqual(again.status, 0)
    assert.match(again.stdout, /each system is released once per tag/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a release attests the build provenance of its packages', () => {
  assert.match(
    updates,
    /permissions:\s+attestations: write\s+contents: write\s+id-token: write\s+env:/,
  )
  assert.match(
    updates,
    /uses: actions\/attest-build-provenance@[0-9a-f]{40} # v4\.\d+\.\d+\s+with:\s+subject-path: release-assets\/GladOffice-\*/,
  )
  before(updates, 'download-artifact', 'attest-build-provenance')
  before(updates, 'attest-build-provenance', 'gh release upload')
  before(updates, 'attest-build-provenance', 'release-assets.mjs --sign')
  // only the job that attests asks for an identity token
  assert.doesNotMatch(pkg, /id-token|attestations/)
})

test('only the owner-approved updates job writes to the release or holds a signing key', () => {
  // the package jobs build and smoke-test, and hand the packages on as artifacts only
  assert.match(pkg, /permissions:\s+contents: read\s+env:/)
  assert.doesNotMatch(pkg + plan, /contents: write|gh release (create|upload|edit)|secrets\./)
  assert.match(pkg, /name: gladoffice-desktop-\$\{\{ runner\.os \}\}\s+path: release-assets\/\*/)
  // the Environment desktop-release waits for the owner and holds the keys, so a run with
  // skip-release-suite publishes nothing without the owner either
  assert.match(updates, /\n {4}environment: desktop-release\n/)
  assert.equal(workflow.match(/environment:/g).length, 1)
  assert.equal(workflow.match(/contents: write/g).length, 1)
  assert.doesNotMatch(workflow.slice(0, workflow.indexOf('\n  updates:')), /secrets\./)
  assert.match(workflow, /owner-skip: \$\{\{ inputs\.skip-release-suite \}\}/)
})

test('a release signs each package its feeds name with minisign before the feeds go up', () => {
  for (const [key, name] of Object.entries(JSON.parse(read('../release-assets.json'))))
    if (!key.startsWith('$')) assert.match(name, /^GladOffice-/)
  assert.match(updates, /needs: \[gate, package\]/)
  // the updater key (a minisign key) only from the environment's secrets, under neutral names;
  // a tag run without it fails before anything goes up (Codex review, 2026-12-14)
  const feeds = stepOf(updates, 'Sign and check')
  assert.match(feeds, /DESKTOP_UPDATE_KEY: \$\{\{ secrets\.DESKTOP_UPDATE_KEY \}\}/)
  assert.match(
    feeds,
    /DESKTOP_UPDATE_KEY_PASSWORD: \$\{\{ secrets\.DESKTOP_UPDATE_KEY_PASSWORD \}\}/,
  )
  assert.match(feeds, /No updater key[^\n]*\n\s+exit 1\n/)
  assert.doesNotMatch(feeds, /gh release/)
  before(updates, '- name: Sign and check', 'gh release ')
  // signed as the app checks (the release's version in the trusted comment), with the key
  // the app trusts, and checked by minisign itself against the app's public key
  assert.match(feeds, /node apps\/desktop\/scripts\/release-assets\.mjs --sign release-assets/)
  assert.match(feeds, /apt-get install -y minisign/)
  assert.match(feeds, /for signature in release-assets\/\*\.minisig; do/)
  assert.match(
    feeds,
    /minisign -V -P "\$\(node apps\/desktop\/scripts\/release-assets\.mjs --app-key\)" -m "\$\{signature%\.minisig\}" -x "\$signature"/,
  )
  assert.doesNotMatch(updates, /minisign -S/)
  // the feeds of the systems this run built, and no other system's
  const check = 'release-check.mjs "$GITHUB_REF_NAME" --feeds release-assets --systems "$SYSTEMS"'
  assert.match(updates, /env:\s+SYSTEMS: \$\{\{ inputs\.systems \}\}/)
  before(feeds, '--sign release-assets', 'minisign -V')
  before(feeds, 'minisign -V', check)
  // then the packages, their signatures, the feeds: an app that saw a feed before its
  // package's signature would refuse the update
  const publish = stepOf(updates, 'Publish')
  assert.match(publish, /for asset in release-assets\/GladOffice-\*; do/)
  before(publish, '"$asset" --clobber', 'release-assets/*.minisig --clobber')
  before(publish, 'release-assets/*.minisig --clobber', 'release-assets/latest*.yml --clobber')
})

test('a release becomes GitHub latest only once its feeds are up', () => {
  // made without latest when the web release has not made it yet
  assert.match(
    stepOf(updates, 'The release'),
    /gh release create "\$GITHUB_REF_NAME" --latest=false --title/,
  )
  const latest = stepOf(updates, 'Mark the release latest')
  assert.match(latest, /gh release edit "\$GITHUB_REF_NAME" --latest\n/)
  // after the feeds, the signatures and the checksums
  before(updates, 'release-assets/latest*.yml --clobber', 'gh release edit')
  before(updates, 'SHA256SUMS SHA256SUMS.minisig --clobber', 'gh release edit')
  assert.equal(workflow.match(/--latest(?!=false)/g).length, 1)
  // never backwards (Codex review, 2026-12-14): one publishing run at a time across tags,
  // and the version checked against GitHub's latest after the approval; an API error
  // other than "no latest yet" fails the run
  assert.match(updates, /concurrency:\s+group: desktop-release-publish\s+cancel-in-progress: false/)
  const newer = stepOf(updates, 'Newer than the latest release')
  assert.match(newer, /gh api "repos\/\$GITHUB_REPOSITORY\/releases\/latest"/)
  assert.match(newer, /grep -q 'HTTP 404'/)
  assert.match(newer, /release-check\.mjs "\$GITHUB_REF_NAME" --previous "\$latest"/)
  before(updates, '- name: Newer than the latest release', '- name: Publish')
  // and never with fewer systems than the latest release had
  assert.match(latest, /PREVIOUS: \$\{\{ steps\.latest\.outputs\.tag \}\}/)
  assert.match(latest, /comm -23 <\(feeds "\$PREVIOUS"\) <\(feeds "\$GITHUB_REF_NAME"\)/)
  before(latest, 'Not marked latest', 'gh release edit')
  // the Install dialog learns of the release from the file the owner commits
  assert.match(latest, /apps\/web\/src\/desktop-releases\.json/)
})

test('a release passes the release gate first and is smoke-tested before it is attached', () => {
  const gate = read('../../../.github/workflows/release-gate.yml')
  // the gate is a reusable workflow that only reads runs: it starts no suite
  assert.match(gate, /on:\s+workflow_call:/)
  assert.match(gate, /args=\(HEAD\)/)
  assert.match(gate, /node tools\/ci\/release-gate\.mjs "\$\{args\[@\]\}"/)
  // and a green Desktop suite run that built the systems this run publishes
  assert.match(workflow, /desktop-systems: \$\{\{ inputs\.systems \}\}/)
  assert.match(gate, /actions: read/)
  assert.doesNotMatch(gate, /actions: write|contents: write|secrets\.|dispatches/)
  assert.match(gate, /value: \$\{\{ jobs\.gate\.outputs\.skipped \}\}/)
  // builds nothing before it passes
  assert.doesNotMatch(workflow, /actions: write/)
  // the owner's skip says so in the release notes
  const attach = stepOf(updates, 'The release')
  assert.match(attach, /SKIPPED: \$\{\{ needs\.gate\.outputs\.skipped \}\}/)
  assert.match(attach, /Release suite skipped by owner/)
  assert.match(attach, /--notes "\$notes"/)
  // nothing the release suite ran on the commit is rerun
  assert.doesNotMatch(workflow, /node --test|cargo test|playwright test/)
  // the tag names the app's version before anything is built
  before(pkg, 'release-check.mjs "$GITHUB_REF_NAME"', 'scripts/package.mjs')
  // the Store's version forms only where the Store package is made: a tester tag still
  // releases the web build and the Linux packages
  assert.match(pkg, /if \[ "\$RUNNER_OS" = "Windows" \]; then store=\(--store\); fi/)
  assert.equal(
    pkg.match(/release-check\.mjs "\$GITHUB_REF_NAME"[^\n]*"\$\{store\[@\]\}"/g)?.length,
    2,
  )
  assert.doesNotMatch(read('../../../.github/workflows/release-web.yml'), /--store/)
  // the built web distribution opens Home and a file of each family, and the installed
  // Linux package starts and its page reaches the addon, before the assets leave the job
  assert.match(
    pkg,
    /smoke-deploy\.mjs --main http:\/\/127\.0\.0\.1:4174\/ --only app-loads,files-open/,
  )
  assert.match(pkg, /\n\s+node apps\/desktop\/scripts\/launch-check\.mjs \/usr\/bin\/gladoffice\n/)
  for (const step of ['smoke-deploy.mjs', 'launch-check.mjs']) {
    before(pkg, 'release-assets.mjs', step)
    before(pkg, step, 'name: gladoffice-desktop-${{ runner.os }}')
  }
})

test('the release workflow packs the Store package on Windows and keeps it off the release', () => {
  // docs/spec/desktop.md, Microsoft Store package (MSIX): the unpacked Electron app
  const step = pkg.slice(pkg.indexOf('- name: Microsoft Store package'))
  assert.match(
    step,
    /if: runner\.os == 'Windows'\s+run: node apps\/desktop\/scripts\/msix\.mjs \.cache\/desktop-out\/win-unpacked msix-layout store-assets/,
  )
  before(pkg, 'scripts/package.mjs', 'scripts/msix.mjs')
  assert.match(
    pkg,
    /name: gladoffice-store-msix\s+path: store-assets\/\*\.msix\s+if-no-files-found: error/,
  )
  // the unsigned MSIX never reaches the GitHub Release: its artifact is not the one the
  // updates job downloads (gladoffice-desktop-*), and only release-assets/ is uploaded
  assert.doesNotMatch(workflow, /gh release upload[^\n]*store-assets/)
  assert.match(updates, /pattern: gladoffice-desktop-\*/)
  assert.equal(JSON.parse(read('../store.json')).asset, 'GladOffice-windows-x64.msix')
  // the Desktop suite packs it too and registers the layout before a release
  const suite = read('../../../.github/workflows/desktop-suite.yml')
  assert.match(
    suite,
    /scripts\/msix\.mjs \.cache\/desktop-out\/win-unpacked msix-layout store-assets/,
  )
  assert.match(
    suite,
    /AllowDevelopmentWithoutDevLicense[\s\S]*Add-AppxPackage -Register[\s\S]*Remove-AppxPackage/,
  )
})
