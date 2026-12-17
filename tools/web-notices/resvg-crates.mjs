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
// It runs `cargo fetch` in <dir> and reads a few texts from GitHub, then prints the new file's
// sha256 for provenance.json.
import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rustComponents } from '../gen-web-notices.mjs'
import {
  crateId,
  fetchText,
  mit,
  sourceNotices,
  unlistedCrates,
  writeInventory,
} from './wasm-crates.mjs'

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

// the active toolchain's standard library is not the one in the binary (rustc below)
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
const missing = [
  ...unlistedCrates(wasm, crates),
  ...[...wasm.matchAll(/git\/checkouts\/[^/]+\/([0-9a-f]{7})\//g)]
    .map(([, rev]) => `git revision ${rev}`)
    .filter((rev) => !lock.includes(`#${rev.slice(-7)}`)),
]
if (missing.length) throw new Error(`index_bg.wasm holds crates the lock lacks: ${missing}`)
const rustc = [...new Set([...wasm.matchAll(/rustc\/([0-9a-f]{40})\//g)].map((m) => m[1]))]
if (rustc.length !== 1) throw new Error(`index_bg.wasm names rustc ${rustc.join(', ') || 'none'}`)

// git crates are patched forks: their source is the locked fork and revision, not the manifest's
for (const [, name, version, url, rev] of lock.matchAll(
  /name = "([^"]+)"\nversion = "([^"]+)"\nsource = "git\+([^?#"]+)[^#"]*#([0-9a-f]+)"/g,
)) {
  const c = crates.find((c) => crateId(c) === `${name}@${version}`)
  if (c) c.source = `${url} at ${rev}`
}

// Licence texts a published crate leaves out, from its repository: at the revision the crate's
// .cargo_vcs_info.json names (pathfinder's own revisions for color, content and geometry are
// not on GitHub; simd's is, from the same repository), or for siphasher, whose COPYING names
// the MIT and Apache texts, at the later revision that added them.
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
  'siphasher@0.3.11': ['LICENSE-APACHE', 'LICENSE-APACHE'].map(
    (file) => `${raw}/jedisct1/rust-siphash/07a910ae2ad302c795c7fca173e997c0eb923c40/${file}`,
  ),
}

for (const c of crates) {
  const crate = crateId(c)
  // safer-bytes (woff2's) says MIT in its Cargo.toml and has no licence file or copyright line
  // at any revision, so the MIT text names its repository's authors
  if (crate === 'safer-bytes@0.2.0' && !c.texts.length)
    c.texts.push({
      file: 'LICENSE-APACHE (from the Cargo.toml license field)',
      text: mit(
        'Copyright (c) the safer-bytes authors (https://github.com/danieleades/safer-bytes)',
      ),
    })
  for (const url of upstream[crate] ?? []) c.texts.push({ file: url, text: await fetchText(url) })
  c.texts.push(...sourceNotices(c))
}

// The standard library of the compiler that built the binary, from rust-lang/rust at that
// revision (a 2023 nightly ships no COPYRIGHT-library.html; the repository's COPYRIGHT and
// LICENSES are its inventory).
const rust = `${raw}/rust-lang/rust/${rustc[0]}`
const standardLibrary = {
  name: `Rust standard library: rustc ${rustc[0]}`,
  license: 'MIT OR Apache-2.0, with original third-party exceptions',
  source: `https://github.com/rust-lang/rust at ${rustc[0]}`,
  texts: await Promise.all(
    [
      'COPYRIGHT',
      'LICENSE-APACHE',
      'LICENSE-APACHE',
      ...['Apache-2.0', 'BSD-2-Clause', 'LLVM-exception', 'MIT', 'OFL-1.1', 'Unicode-DFS-2016'].map(
        (name) => `LICENSES/${name}.txt`,
      ),
    ].map(async (file) => ({
      file: file.startsWith('LICENSES/') ? `LICENSE-${file.slice(9)}` : file,
      text: await fetchText(`${rust}/${file}`),
    })),
  ),
}

writeInventory(
  join(here, 'licenses/resvg-js-crates-LICENSES.txt'),
  `The Rust crates compiled into @resvg/resvg-wasm 2.6.2 (index_bg.wasm), built from\n` +
    `https://github.com/thx/resvg-js at ${commit} (tag v2.6.2),\n` +
    `with the dependency graph reconstructed in GladOffice's\n` +
    `tools/web-notices/resvg-js-2.6.2-Cargo.lock (resvg-js keeps no Cargo.lock). Build and\n` +
    `code-generation crates are listed too. Original licence texts retain upstream ownership.\n\n`,
  crates,
  standardLibrary,
)
