// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

// the desktop check builds and the platforms' own browser engines run in the release suites
// (docs/testing/ci.md)
const workflow = readFileSync(
  new URL('../../../.github/workflows/release-suite.yml', import.meta.url),
  'utf8',
)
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

test('desktop CI runs script regressions and full locked native tests before bundling', () => {
  const scripts = step('Desktop verification script tests')
  for (const file of [
    'preflight.test.mjs',
    'verify-deb.test.mjs',
    'native-notices.test.mjs',
    'ci.test.mjs',
    'app-web.test.mjs',
    'file-associations.test.mjs',
  ])
    assert.ok(scripts.includes(`apps/desktop/scripts/${file}`))
  assert.match(scripts, /run: node --test /)
  const native = step('Native desktop tests')
  // the core and the addon (native/), then the Tauri shell until it is deleted
  assert.match(
    native,
    /^\s*cargo test --locked --manifest-path apps\/desktop\/native\/Cargo.toml --workspace\s*$/m,
  )
  assert.match(
    native,
    /^\s*cargo test --locked --manifest-path apps\/desktop\/src-tauri\/Cargo.toml\s*$/m,
  )
  assert.ok(position('./.github/actions/web-setup') < position('node --test '))
  assert.ok(position('node --test ') < position('cargo test --locked'))
  assert.ok(position('./.github/actions/wasm') < position('cargo test --locked'))
  assert.ok(position('cargo test --locked') < position('bunx tauri build'))
  for (const gate of [scripts, native]) assert.doesNotMatch(gate, /continue-on-error:|if:/)
})

test('desktop CI rejects native Clippy warnings on all targets before bundling', () => {
  const clippy = step('Lint native desktop code')
  assert.match(clippy, /^\s*rustup component add clippy\s*$/m)
  assert.match(
    clippy,
    /^\s*cargo clippy --locked --manifest-path apps\/desktop\/native\/Cargo.toml --workspace --all-targets -- -D warnings\s*$/m,
  )
  assert.match(
    clippy,
    /^\s*cargo clippy --locked --manifest-path apps\/desktop\/src-tauri\/Cargo.toml --all-targets -- -D warnings\s*$/m,
  )
  assert.ok(position('./.github/actions/wasm') < position('cargo clippy'))
  assert.ok(position('cargo clippy') < position('bunx tauri build'))
  assert.doesNotMatch(clippy, /continue-on-error:|if:/)
})

test('desktop CI limits native preflight to Linux and runs it before heavy builds', () => {
  const preflight = step('Linux desktop preflight')
  assert.match(preflight, /if: runner\.os == 'Linux'/)
  assert.match(preflight, /run: node apps\/desktop\/scripts\/preflight.mjs/)
  assert.ok(position('Tauri system libraries') < position('Linux desktop preflight'))
  assert.ok(position('./.github/actions/web-setup') < position('Linux desktop preflight'))
  assert.ok(position('Linux desktop preflight') < position('./.github/actions/wasm'))
  assert.doesNotMatch(preflight, /continue-on-error:|\|\| true/)
})

test('desktop CI inspects actual generated debs before upload and fails on missing output', () => {
  const inspection = step('Verify generated Linux packages')
  assert.match(inspection, /if: runner\.os == 'Linux'/)
  assert.match(inspection, /shell: bash/)
  assert.match(
    inspection,
    /packages=\(apps\/desktop\/src-tauri\/target\/release\/bundle\/deb\/\*\.deb\)/,
  )
  assert.match(inspection, /node apps\/desktop\/scripts\/verify-deb.mjs "\$package"/)
  // the release's post-step first: the apt question and the Debian version (deb-version.mjs)
  assert.ok(
    inspection.indexOf('deb-apt-source.mjs "$package"') <
      inspection.indexOf('verify-deb.mjs "$package"'),
  )
  assert.ok(inspection.includes('deb-apt-source.mjs "$package"'))
  assert.ok(position('bunx tauri build') < position('Verify generated Linux packages'))
  assert.ok(position('Verify generated Linux packages') < position('actions/upload-artifact@'))
  assert.doesNotMatch(inspection, /continue-on-error:|\|\| true/)
  assert.match(
    steps.find((entry) => entry.includes('actions/upload-artifact@')),
    /if-no-files-found: error/,
  )
  assert.doesNotMatch(
    steps.find((entry) => entry.includes('actions/upload-artifact@')),
    /if:|continue-on-error:/,
  )
})

test('desktop CI preserves Linux Windows and both macOS package targets', () => {
  const matrix = desktop.split(/^ {4}runs-on:/m)[0]
  assert.match(matrix, /- os: ubuntu-22\.04\s+bundles: deb,appimage\s+args: ''/)
  assert.match(matrix, /- os: windows-latest\s+bundles: nsis\s+args: ''/)
  for (const arch of ['aarch64', 'x86_64'])
    assert.ok(
      matrix.includes(
        `- os: macos-latest\n            bundles: dmg\n            args: --target ${arch}-apple-darwin`,
      ),
    )
  assert.equal((matrix.match(/- os:/g) ?? []).length, 4)
  assert.match(step('Desktop bundle'), /working-directory: apps\/desktop/)
  assert.match(
    step('Desktop bundle'),
    /bunx tauri build --bundles \$\{\{ matrix.bundles \}\} \$\{\{ matrix.args \}\}/,
  )
})

test('desktop CI preserves browser engines and does not add release or signing actions', () => {
  for (const browser of ['chromium', 'webkit'])
    assert.match(
      workflow,
      new RegExp(`\\{"os": "macos-latest", "name": "macos", "browser": "${browser}"\\}`),
    )
  assert.match(workflow, /\{"os": "windows-latest", "name": "windows", "browser": "chromium"\}/)
  assert.match(workflow, /^permissions:\s+contents: read\s*$/m)
  assert.doesNotMatch(
    workflow,
    /secrets\.|contents: write|gh release|npm publish|TAURI_SIGNING|APPLE_CERTIFICATE|CSC_LINK/,
  )
})

// Only the artifact-discovery/failure propagation shell is exercised here. These
// placeholder files and stub verifier are never GladOffice package evidence.
for (const scenario of ['missing', 'all accepted', 'verifier rejects']) {
  test(
    `Linux artifact gate shell wiring: ${scenario}`,
    { skip: process.platform !== 'linux' },
    () => {
      const inspection = step('Verify generated Linux packages')
      const script = inspection.split('        run: |\n')[1]?.replace(/^ {10}/gm, '')
      assert.ok(script, 'Missing Linux package inspection script')
      const directory = mkdtempSync(join(tmpdir(), 'gladoffice-ci-wiring-'))
      try {
        const scripts = join(directory, 'apps/desktop/scripts')
        mkdirSync(scripts, { recursive: true })
        writeFileSync(
          join(scripts, 'verify-deb.mjs'),
          `import { appendFileSync } from 'node:fs'\nappendFileSync('visited.jsonl', JSON.stringify(process.argv[2]) + '\\n')\nif (process.argv[2].includes('reject')) process.exit(23)\n`,
        )
        // the post-step is a no-op here: only the wiring is under test
        writeFileSync(join(scripts, 'deb-apt-source.mjs'), '')
        const bundle = join(directory, 'apps/desktop/src-tauri/target/release/bundle/deb')
        mkdirSync(bundle, { recursive: true })
        if (scenario !== 'missing') {
          writeFileSync(join(bundle, 'gladoffice first.deb'), 'Wiring placeholder, not a package')
          writeFileSync(
            join(
              bundle,
              scenario === 'verifier rejects' ? 'gladoffice reject.deb' : 'gladoffice second.deb',
            ),
            'Wiring placeholder, not a package',
          )
        }
        const result = spawnSync('bash', ['-euo', 'pipefail', '-c', script], {
          cwd: directory,
          encoding: 'utf8',
          timeout: 10000,
        })
        assert.equal(result.error, undefined)
        if (scenario === 'missing') {
          assert.notEqual(result.status, 0)
          assert.match(result.stdout + result.stderr, /No generated deb packages/)
        } else {
          assert.equal(result.status, scenario === 'all accepted' ? 0 : 23, result.stderr)
          const visited = readFileSync(join(directory, 'visited.jsonl'), 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line))
          assert.equal(visited.length, 2)
          assert.ok(
            visited.every((path) =>
              path.startsWith('apps/desktop/src-tauri/target/release/bundle/deb/'),
            ),
          )
          assert.ok(visited.some((path) => path.endsWith('gladoffice first.deb')))
        }
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    },
  )
}
