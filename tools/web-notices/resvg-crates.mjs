// SPDX-License-Identifier: Apache-2.0
// Writes licenses/resvg-js-crates-LICENSES.txt: the licence texts of the Rust crates inside
// @resvg/resvg-wasm 2.6.2's index_bg.wasm, which the CLI ships as resvg.wasm.
//
// resvg-js keeps no Cargo.lock in git, so resvg-js-2.6.2-Cargo.lock records the graph: crates.io
// versions as of the v2.6.2 commit (2024-03-26), the two patched git crates at the revisions the
// shipped binary names. The run fails unless every crate path compiled into that binary is in
// the graph.
//
//   git clone --depth 1 --branch v2.6.2 https://github.com/thx/resvg-js <dir>
//   node tools/web-notices/resvg-crates.mjs <dir>
//
// It runs `cargo fetch` in <dir> (crates.io and GitHub), then prints the new file's sha256 for
// provenance.json.
import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { requireLicense, rustComponents } from '../gen-web-notices.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const checkout = resolve(process.argv[2] ?? '')
const commit = '9ca058462ac529120c8cc84ddcd6fef644cc5406'
const head = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
if (head !== commit) throw new Error(`${checkout} is at ${head}, not resvg-js v2.6.2 (${commit})`)

copyFileSync(join(here, 'resvg-js-2.6.2-Cargo.lock'), join(checkout, 'Cargo.lock'))
// the checkout's rust-toolchain pins a 2023 nightly; the graph does not depend on it
const env = { ...process.env, RUSTUP_TOOLCHAIN: process.env.RUSTUP_TOOLCHAIN ?? 'stable' }
process.env.RUSTUP_TOOLCHAIN = env.RUSTUP_TOOLCHAIN
execFileSync('cargo', ['fetch', '--locked'], { cwd: checkout, env, stdio: 'inherit' })

// the standard library is listed once for all of the CLI's WebAssembly (packages/cli/build.mjs)
const crates = rustComponents(checkout, ['Cargo.toml']).components.filter(
  (c) => c.name.startsWith('Rust/WASM: ') && !c.name.startsWith('Rust/WASM: resvg-js@'),
)

const wasm = readFileSync(
  createRequire(join(here, '../../packages/cli/package.json')).resolve(
    '@resvg/resvg-wasm/index_bg.wasm',
  ),
  'latin1',
)
const lock = readFileSync(join(checkout, 'Cargo.lock'), 'utf8')
const names = new Set(crates.map((c) => c.name.slice('Rust/WASM: '.length)))
const missing = [
  ...[...wasm.matchAll(/registry\/src\/[^/]+\/([\w-]+)-(\d+\.\d+\.\d+)\//g)]
    .map(([, name, version]) => `${name}@${version}`)
    .filter((crate) => !names.has(crate)),
  ...[...wasm.matchAll(/git\/checkouts\/[^/]+\/([0-9a-f]{7})\//g)]
    .map(([, rev]) => `git revision ${rev}`)
    .filter((rev) => !lock.includes(`#${rev.slice(-7)}`)),
]
if (missing.length) throw new Error(`index_bg.wasm holds crates the lock lacks: ${missing}`)

// Published crates that leave their licence file out: the texts of the repository at the
// revision the crate's .cargo_vcs_info.json names (pathfinder's own revisions for color,
// content and geometry are not on GitHub; simd's is, from the same repository).
const raw = 'https://raw.githubusercontent.com'
const pathfinder = ['LICENSE-APACHE', 'LICENSE-APACHE'].map(
  (file) => `${raw}/servo/pathfinder/78482d8afe09098c14ea213876e751d4c84e9a6d/${file}`,
)
const upstream = {
  'alloc-stdlib@0.2.2': [
    `${raw}/dropbox/rust-alloc-no-stdlib/6032b6a9b20e03737135c55a0270ccffcc1438ef/LICENSE`,
  ],
  'napi-build@2.1.2': [`${raw}/napi-rs/napi-rs/95af8065c0dcab4374c8e183e3b10b89ca36516f/LICENSE`],
  'pathfinder_color@0.5.0': pathfinder,
  'pathfinder_content@0.5.0': pathfinder,
  'pathfinder_geometry@0.5.1': pathfinder,
  'pathfinder_simd@0.5.2': pathfinder,
}
// safer-bytes (woff2's) says MIT in its Cargo.toml and has no licence file or copyright line
// at any revision, so the MIT text names its repository's authors
const mit = `MIT License

Copyright (c) the safer-bytes authors (https://github.com/danieleades/safer-bytes)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`
for (const c of crates) {
  const crate = c.name.slice('Rust/WASM: '.length)
  if (c.texts.length) continue
  if (crate === 'safer-bytes@0.2.0')
    c.texts = [{ file: 'LICENSE-APACHE (from the Cargo.toml license field)', text: mit }]
  for (const url of upstream[crate] ?? []) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${url}: ${response.status}`)
    c.texts.push({ file: url, text: await response.text() })
  }
}

const out = join(here, 'licenses/resvg-js-crates-LICENSES.txt')
const text =
  `The Rust crates compiled into @resvg/resvg-wasm 2.6.2 (index_bg.wasm), built from\n` +
  `https://github.com/thx/resvg-js at ${commit} (tag v2.6.2),\n` +
  `with the dependency graph recorded in GladOffice's\n` +
  `tools/web-notices/resvg-js-2.6.2-Cargo.lock. Build and\n` +
  `code-generation crates are listed too. Original licence texts retain upstream ownership.\n\n` +
  crates
    .map((c) => {
      requireLicense(c.name, c.texts)
      return (
        `${c.name.slice('Rust/WASM: '.length)} (${c.license})${c.source ? `\nSource: ${c.source}` : ''}\n\n` +
        // LF only: git normalises the checked-in file, and provenance.json hashes its bytes
        c.texts
          .map(({ file, text }) => `--- ${file} ---\n${text.trim().replace(/\r\n?/g, '\n')}`)
          .join('\n\n')
      )
    })
    .join(`\n\n${'-'.repeat(72)}\n\n`) +
  '\n'
writeFileSync(out, text)
console.log(`${crates.length} crates; sha256 ${createHash('sha256').update(text).digest('hex')}`)
