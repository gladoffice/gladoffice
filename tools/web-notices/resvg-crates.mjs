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
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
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

// the active toolchain's standard library is not the one in the binary (rustc below)
const crates = rustComponents(checkout, ['Cargo.toml']).components.filter(
  (c) => c.name.startsWith('Rust/WASM: ') && !c.name.startsWith('Rust/WASM: resvg-js@'),
)
const crateId = (c) => c.name.replace(/^Rust\/WASM: /, '')

const wasm = readFileSync(
  createRequire(join(here, '../../packages/cli/package.json')).resolve(
    '@resvg/resvg-wasm/index_bg.wasm',
  ),
  'latin1',
)
const lock = readFileSync(join(checkout, 'Cargo.lock'), 'utf8')
const names = new Set(crates.map(crateId))
const missing = [
  ...[...wasm.matchAll(/registry\/src\/[^/]+\/([\w-]+)-(\d+\.\d+\.\d+)\//g)]
    .map(([, name, version]) => `${name}@${version}`)
    .filter((crate) => !names.has(crate)),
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

const mit = (holder) => `MIT License

${holder}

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
const fetchText = async (url) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return response.text()
}

// A source file that carries someone else's copyright (Google's in brotli, Dmitry Vyukov's in
// futures-channel, Anthony Dekker's in color_quant…) keeps its own notice: every comment that
// holds a copyright line the crate's licence texts do not, verbatim. One that only points to
// the MIT licence gets the full MIT text under that line.
const sourceFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(join(dir, entry.name))
      : entry.name.endsWith('.rs')
        ? [join(dir, entry.name)]
        : [],
  )
const copyrightLine = /copyright\s*(?:\(c\)|©)?\s*\d{4}/i
function sourceNotices(c) {
  const known = c.texts.map(({ text }) => text).join('\n')
  const notices = []
  for (const path of sourceFiles(join(c.directory, 'src'))) {
    const source = readFileSync(path, 'utf8').replace(/\r\n?/g, '\n')
    const comments = source.match(/\/\*[\s\S]*?\*\/|(?:^[ \t]*\/\/.*\n?)+/gm) ?? []
    for (const comment of comments) {
      const lines = comment.split('\n').filter((line) => copyrightLine.test(line))
      const holder = lines
        .map((line) => line.replace(/^[\s/*!]+/, '').trim())
        .find((line) => !known.includes(line))
      if (!holder || notices.some(({ text }) => text.includes(comment.trim()))) continue
      const pointsToMit = /MIT license/i.test(comment) && !/Permission is hereby/i.test(comment)
      notices.push({
        file: `${relative(c.directory, path)} (notice in the source)`,
        text: comment.trim() + (pointsToMit ? `\n\n${mit(holder)}` : ''),
      })
    }
  }
  return notices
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

const out = join(here, 'licenses/resvg-js-crates-LICENSES.txt')
const text =
  `The Rust crates compiled into @resvg/resvg-wasm 2.6.2 (index_bg.wasm), built from\n` +
  `https://github.com/thx/resvg-js at ${commit} (tag v2.6.2),\n` +
  `with the dependency graph reconstructed in GladOffice's\n` +
  `tools/web-notices/resvg-js-2.6.2-Cargo.lock (resvg-js keeps no Cargo.lock). Build and\n` +
  `code-generation crates are listed too. Original licence texts retain upstream ownership.\n\n` +
  [...crates, standardLibrary]
    .map((c) => {
      requireLicense(c.name, c.texts)
      return (
        `${crateId(c)} (${c.license})${c.source ? `\nSource: ${c.source}` : ''}\n\n` +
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
