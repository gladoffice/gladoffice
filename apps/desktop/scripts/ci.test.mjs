// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { desktopSystemsOf } from '../../../tools/ci/release-gate.mjs'

// the desktop check builds run in the Desktop suite, the platforms' own browser engines in the
// release suites (docs/testing/ci.md)
const read = (name) =>
  readFileSync(new URL(`../../../.github/workflows/${name}`, import.meta.url), 'utf8')
const workflow = read('desktop-suite.yml')
const suite = read('release-suite.yml')
const plan = workflow.split(/^ {2}plan:\s*$/m)[1]?.split(/^ {2}\S/m)[0] ?? ''
// the desktop job, up to the next job
const desktop = workflow.split(/^ {2}desktop:\s*$/m)[1]?.split(/^ {2}\S/m)[0] ?? ''
// The workflow's job/step indentation is part of this small source-contract test;
// YAML syntax is also checked by the repository's formatting gate.
const steps = desktop.split(/^ {6}- /m).slice(1)
const step = (name) => {
  const result = steps.find((entry) => entry.startsWith(`name: ${name}\n`))
  assert.ok(result, `Missing desktop step: ${name}`)
  return result
}
const position = (text) => {
  const result = steps.findIndex((entry) => entry.includes(text))
  assert.notEqual(result, -1, `Missing desktop command: ${text}`)
  return result
}

test('desktop CI builds each system with electron-builder, macOS on Apple silicon', () => {
  // the plan turns the systems input into the matrix
  assert.match(desktop, /matrix: \$\{\{ fromJSON\(needs\.plan\.outputs\.matrix\) \}\}/)
  for (const [system, os, target, args] of [
    ['linux', 'ubuntu-22.04', 'x86_64-unknown-linux-gnu', '--linux deb,AppImage'],
    ['windows', 'windows-latest', 'x86_64-pc-windows-msvc', '--win'],
    ['macos', 'macos-latest', 'aarch64-apple-darwin', '--mac --arch arm64'],
  ])
    assert.ok(
      plan.includes(
        `${system}) include+=('{"system":"${system}","os":"${os}","target":"${target}","package":"${args}"}') ;;`,
      ),
      `${os} ${target}`,
    )
  // Intel Macs and the .rpm are new packages, apart from the released ones (below)
  assert.equal((plan.match(/"os":/g) ?? []).length, 3)
  // macOS only ever in a run of its own, which no release waits for
  assert.match(
    workflow,
    /options:\n {10}- linux,windows\n {10}- linux\n {10}- windows\n {10}- macos\n {8}default: linux,windows\n/,
  )
  assert.doesNotMatch(desktop, /rpm|flatpak|tauri|webkit2gtk|gstreamer/i)
  // macOS builds unsigned until the Apple Developer account
  assert.match(desktop, /CSC_IDENTITY_AUTO_DISCOVERY: 'false'/)
  assert.match(
    step('Desktop packages'),
    /node apps\/desktop\/scripts\/package\.mjs --out \.cache\/desktop-out \$\{\{ matrix\.package \}\} --cargo-target apps\/desktop\/native\/target\/\$\{\{ matrix\.target \}\} --libraries \.cache\/desktop-libraries/,
  )
  // a check build: no converter (a release asset only the release workflow downloads)
  assert.match(step('Web build for the app'), /GLADOFFICE_CONVERT_DIR: ''/)
  assert.ok(position('node node_modules/electron/install.js') < position('scripts/package.mjs'))
  assert.ok(position('scripts/app-web.mjs --desktop') < position('scripts/package.mjs'))
  assert.ok(
    position(
      '-p gladoffice-desktop-node -p gladoffice-desktop-core --target ${{ matrix.target }}',
    ) < position('scripts/package.mjs'),
  )
  for (const library of ['onnxruntime', 'tesseract'])
    assert.match(
      desktop,
      new RegExp(
        `${library}\\.mjs (stage|build) \\$\\{\\{ matrix\\.target \\}\\} \\.cache/desktop-libraries/${library}`,
      ),
    )
})

test('desktop CI runs script regressions and full locked native tests before packaging', () => {
  const scripts = step('Desktop verification script tests')
  assert.match(scripts, /if: runner\.os == 'Linux'/)
  // the crate graph is read offline, so the crates are fetched first
  assert.match(
    scripts,
    /^\s*cargo fetch --locked --manifest-path apps\/desktop\/native\/Cargo\.toml\n\s*node --test 'apps\/desktop\/scripts\/\*\.test\.mjs'$/m,
  )
  const native = step('Native desktop tests')
  assert.match(
    native,
    /^\s*cargo test --locked --manifest-path apps\/desktop\/native\/Cargo.toml --workspace\s*$/m,
  )
  assert.match(native, /node --test apps\/desktop\/native\/node\/addon\.test\.mjs/)
  assert.match(step('Electron unit tests'), /bun run --filter @gladoffice\/desktop test:electron/)
  assert.ok(position('./.github/actions/web-setup') < position('node --test '))
  assert.ok(position('./.github/actions/wasm') < position('cargo test --locked'))
  assert.ok(position('cargo test --locked') < position('scripts/package.mjs'))
  for (const gate of [native, step('Electron unit tests')])
    assert.doesNotMatch(gate, /continue-on-error:|if:/)
})

test('a new package is built only when asked for, in a run no release counts or waits for', () => {
  const job = (name) =>
    workflow.split(new RegExp(`^ {2}${name}:\\s*$`, 'm'))[1].split(/^ {2}\S/m)[0]
  assert.match(
    workflow,
    /new-packages:\n[^\n]*\n {8}type: choice\n {8}options:\n {10}- none\n {10}- rpm\n {10}- macos-x64\n {10}- rpm,macos-x64\n {8}default: none\n/,
  )
  // the released systems' jobs run without one, and only then
  assert.match(plan, /^\s*if: inputs\.new-packages == 'none'$/m)
  assert.match(job('notify'), /if: \$\{\{ failure\(\) && inputs\.new-packages == 'none' \}\}/)
  assert.match(job('rpm'), /needs: web\n {4}if: contains\(inputs\.new-packages, 'rpm'\)\n/)
  assert.match(
    job('macos-x64'),
    /needs: web\n {4}if: contains\(inputs\.new-packages, 'macos-x64'\)\n/,
  )
  // the gate reads the systems from the run's name
  assert.match(
    workflow,
    /^run-name: Desktop suite \(\$\{\{ inputs\.new-packages == 'none' && inputs\.systems \|\| format\('new packages \{0\}', inputs\.new-packages\) \}\}\)$/m,
  )
  assert.deepEqual(desktopSystemsOf('Desktop suite (linux,windows)'), ['linux', 'windows'])
  assert.deepEqual(desktopSystemsOf('Desktop suite (new packages rpm,macos-x64)'), [])
  // nor does such a run take the place of a waiting one of the same systems
  assert.match(
    workflow,
    /group: desktop-suite-\$\{\{ github\.ref \}\}-\$\{\{ inputs\.new-packages == 'none' && inputs\.systems \|\| inputs\.new-packages \}\}\n/,
  )
  assert.match(job('rpm'), /package\.mjs --out \.cache\/desktop-out --linux rpm /)
  assert.match(job('rpm'), /verify-deb\.mjs \.cache\/desktop-out\/GladOffice-linux-x86_64\.rpm /)
  assert.match(job('rpm'), /fedora:latest[\s\S]*rpm-smoke\.sh/)
  assert.match(job('macos-x64'), /runs-on: macos-15-intel\n/)
  assert.match(job('macos-x64'), /--mac --arch x64 /)
  assert.doesNotMatch(job('macos-x64'), /onnxruntime\.mjs/)
})

// the web build needs all of the macOS runner's memory
test('the macOS job takes its web build from Linux and starts the unsigned app', () => {
  const web = workflow.split(/^ {2}web:\s*$/m)[1]?.split(/^ {2}\S/m)[0] ?? ''
  assert.match(
    web,
    /if: inputs\.systems == 'macos' \|\| inputs\.new-packages != 'none'\n {4}runs-on: ubuntu-latest/,
  )
  assert.match(web, /node apps\/desktop\/scripts\/app-web\.mjs --desktop/)
  assert.match(step('The web build made on Linux'), /if: runner\.os == 'macOS'/)
  assert.match(step('Web build for the app'), /if: runner\.os != 'macOS'/)
  // Smart Denoise's model and the text recognition's language data, which the native tests read
  assert.match(
    step('Setup with every pack'),
    /packs: \$\{\{ runner\.os == 'macOS' && 'denoise,pdf' \|\| 'all' \}\}/,
  )
  // the web job is skipped for the other systems, whose desktop jobs still run
  assert.match(
    desktop,
    /needs: \[plan, web\]\n[^\n]*\n {4}if: \$\{\{ !failure\(\) && !cancelled\(\) && inputs\.new-packages == 'none' \}\}/,
  )
  assert.ok(position('scripts/package.mjs') < position('name: Start the macOS app'))
  // the bundle is named after electron-builder.json's executableName, not its productName
  assert.match(
    step('Start the macOS app'),
    /launch-check\.mjs .*\/mac-arm64\/gladoffice\.app\/Contents\/MacOS\/gladoffice$/m,
  )
  assert.match(
    step('Desktop smoke and OS checks'),
    /mac-arm64\/gladoffice\.app\/Contents\/Resources/,
  )
})

test('desktop CI rejects native Clippy warnings on all targets before packaging', () => {
  const clippy = step('Lint native desktop code')
  assert.match(clippy, /^\s*rustup component add clippy\s*$/m)
  assert.match(
    clippy,
    /^\s*cargo clippy --locked --manifest-path apps\/desktop\/native\/Cargo.toml --workspace --all-targets -- -D warnings\s*$/m,
  )
  assert.ok(position('./.github/actions/wasm') < position('cargo clippy'))
  assert.ok(position('cargo clippy') < position('scripts/package.mjs'))
  assert.doesNotMatch(clippy, /continue-on-error:|if:/)
})

test('desktop CI inspects the built .deb and collects the assets before upload', () => {
  const inspection = step('Verify the Linux package')
  assert.match(inspection, /if: runner\.os == 'Linux'/)
  assert.match(
    inspection,
    /node apps\/desktop\/scripts\/verify-deb\.mjs \.cache\/desktop-out\/GladOffice-linux-amd64\.deb --native-licenses \.cache\/desktop-out\/stage\/resources\/licenses/,
  )
  // the release's own collection: each feed names only assets of this build
  assert.match(
    step('Release asset names'),
    /node apps\/desktop\/scripts\/release-assets\.mjs \.cache\/desktop-out desktop-assets/,
  )
  assert.ok(position('scripts/package.mjs') < position('verify-deb.mjs'))
  assert.ok(position('verify-deb.mjs') < position('actions/upload-artifact@'))
  assert.doesNotMatch(inspection, /continue-on-error:|\|\| true/)
  const upload = steps.find((entry) => entry.includes('actions/upload-artifact@'))
  assert.match(upload, /if-no-files-found: error/)
  assert.doesNotMatch(upload, /if:|continue-on-error:/)
})

test('desktop CI runs the electron E2E project on Linux under Xvfb and the smoke elsewhere', () => {
  const e2e = step('Desktop E2E')
  assert.match(e2e, /if: runner\.os == 'Linux'/)
  assert.match(e2e, /xvfb-run -a /)
  // a window manager, or Maximize does nothing under Xvfb; the specs start once it is up
  assert.match(e2e, /apt-get install -y xvfb openbox x11-utils/)
  assert.ok(e2e.indexOf('openbox &') < e2e.indexOf('_NET_SUPPORTING_WM_CHECK'))
  assert.ok(e2e.lastIndexOf('_NET_SUPPORTING_WM_CHECK') < e2e.indexOf('bunx playwright'))
  // electron.ts uses the display only when told to, so a run never opens a window elsewhere
  assert.match(e2e, /GLADOFFICE_E2E_DISPLAY="\$DISPLAY"/)
  assert.match(
    e2e,
    /bunx playwright test -c e2e\/desktop\/playwright\.config\.ts --project=electron/,
  )
  const smoke = step('Desktop smoke and OS checks')
  assert.match(smoke, /if: runner\.os != 'Linux'/)
  assert.match(
    smoke,
    /bunx playwright test -c e2e\/desktop\/playwright\.config\.ts --project=electron probe\.spec\.ts mp4\.spec\.ts native\.spec\.ts spell\.spec\.ts\n/,
  )
  // native.spec.ts skips without the package's resources
  for (const run of [e2e, smoke])
    assert.match(run, /GLADOFFICE_PACKAGED_RESOURCES: \.cache\/desktop-out\//)
  // the development build both drive: the bundle, the addon and the web build
  for (const run of ['Desktop E2E', 'Desktop smoke and OS checks'])
    assert.ok(position('electron:build') < position(`name: ${run}\n`), run)
  const install = step('Windows install and uninstall')
  assert.match(install, /if: runner\.os == 'Windows'/)
  assert.match(install, /GladOffice-windows-x64-setup\.exe/)
  assert.match(install, /Uninstall GladOffice\.exe/)
  // another program's defaults outlive the uninstall, in the real registry
  for (const check of ['.docx after the uninstall', '.gladdoc after the uninstall'])
    assert.ok(install.includes(`Assert-Equal '${check}'`), check)
  // the spec skips without the installer
  const over = step('Windows installer over an open GladOffice')
  assert.match(over, /if: runner\.os == 'Windows'/)
  assert.match(over, /GLADOFFICE_SETUP: desktop-assets\\GladOffice-windows-x64-setup\.exe\n/)
  assert.match(over, /--project=electron windows-installer\.spec\.ts\n/)
  // the ignored test needs the volumes this step makes
  const volumes = step('File commands on FAT32, exFAT and a network share')
  assert.match(volumes, /if: runner\.os == 'Windows'/)
  assert.match(volumes, /GLADOFFICE_TEST_VOLUMES = /)
  assert.match(volumes, /--lib on_other_volumes -- --ignored/)
})

test('desktop CI preserves browser engines and does not add release or signing actions', () => {
  for (const browser of ['chromium', 'webkit'])
    assert.match(
      suite,
      new RegExp(`\\{"os": "macos-latest", "name": "macos", "browser": "${browser}"\\}`),
    )
  assert.match(suite, /\{"os": "windows-latest", "name": "windows", "browser": "chromium"\}/)
  for (const text of [workflow, suite]) {
    assert.match(text, /^permissions:\s+contents: read\s*$/m)
    assert.doesNotMatch(
      text,
      /secrets\.|contents: write|gh release|npm publish|DESKTOP_UPDATE_KEY|TAURI_SIGNING|APPLE_CERTIFICATE|CSC_LINK|minisign -S/,
    )
  }
})

// Windows runs a step without `shell:` in PowerShell, which goes on past a failed command and
// takes only the last one's exit code; bash on the runners stops at the first (`-e`).
test('a desktop step with several commands names its shell, so a failed one fails the step on Windows too', () => {
  const release = read('desktop-release.yml')
  const jobs = [
    ['desktop-suite desktop', steps],
    [
      'desktop-release package',
      release
        .slice(release.indexOf('\n  package:'), release.indexOf('\n  updates:'))
        .split(/^ {6}- /m)
        .slice(1),
    ],
  ]
  for (const [job, list] of jobs)
    for (const entry of list) {
      const block = /^ {8}run: \|\n((?: {10}.*\n|\s*\n)*)/m.exec(entry)?.[1] ?? ''
      const commands = block
        .split('\n')
        .filter((line) => line.trim() && !line.trim().startsWith('#'))
      if (commands.length < 2) continue
      const name = `${job}: ${entry.split('\n')[0]}`
      assert.match(entry, /^ {8}shell: (bash|pwsh)$/m, name)
      // a cmdlet's error stops pwsh only so; a program's exit code is checked by the step
      if (/^ {8}shell: pwsh$/m.test(entry))
        assert.equal(commands[0].trim(), "$ErrorActionPreference = 'Stop'", name)
    }
})
