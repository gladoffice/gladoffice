// SPDX-License-Identifier: Apache-2.0
// Writes licenses/pdfjs-qcms-crates-LICENSES.txt: the licence texts of the Rust crates inside
// pdfjs-dist 6.2.108's wasm/qcms_bg.wasm, which the web build copies to pdfjs/<version>/wasm/.
//
// pdf.js commit e7acffcef36eec7e77ade4f77e5e8ca0639c44d2 built that binary from pdf.js.qcms at
// the revision below, whose Docker build copies no Cargo.lock and runs `cargo update`, so
// pdfjs-qcms-2ae4ee7-Cargo.lock records the graph it resolved (tools/web-notices/README.md).
// The run fails unless every crate path compiled into the binary is in the graph and the
// active rustc is the one that built it.
//
//   rustup toolchain install 1.97.1 --profile minimal
//   git clone https://github.com/mozilla/pdf.js.qcms <dir>
//   git -C <dir> checkout 2ae4ee72334782928210ba4050e3e77d9b2d35be
//   node tools/web-notices/qcms-crates.mjs <dir>
//
// It runs `cargo fetch` in <dir> and reads qcms's COPYING from GitHub, then prints the new
// file's sha256 for provenance.json.
import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { requireActiveRustc, rustComponents } from '../gen-web-notices.mjs'
import { fetchText, sourceNotices, unlistedCrates, writeInventory } from './wasm-crates.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const checkout = resolve(process.argv[2] ?? '')
const commit = '2ae4ee72334782928210ba4050e3e77d9b2d35be'
const head = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
if (head !== commit) throw new Error(`${checkout} is at ${head}, not pdf.js.qcms ${commit}`)
const pdfjs = join(here, '../../node_modules/pdfjs-dist')
const { version } = JSON.parse(readFileSync(join(pdfjs, 'package.json'), 'utf8'))
if (version !== '6.2.108') throw new Error(`pdfjs-dist is ${version}, not 6.2.108`)

copyFileSync(join(here, 'pdfjs-qcms-2ae4ee7-Cargo.lock'), join(checkout, 'Cargo.lock'))
process.env.RUSTUP_TOOLCHAIN ??= '1.97.1'
execFileSync('cargo', ['fetch', '--locked'], { cwd: checkout, stdio: 'inherit' })

// the wrapper's own manifest names no licence; pdfjs-dist ships its LICENSE_PDFJS_QCMS
const rust = rustComponents(checkout, ['Cargo.toml'], ['qcms_pdf_js'])
const [standardLibrary, ...crates] = rust.components
standardLibrary.source = `https://github.com/rust-lang/rust at ${rust.rustc}`
const wasm = readFileSync(join(pdfjs, 'wasm/qcms_bg.wasm'))
requireActiveRustc([['qcms_bg.wasm', wasm]], rust.rustc)
const missing = unlistedCrates(wasm.toString('latin1'), crates)
if (missing.length) throw new Error(`qcms_bg.wasm holds crates the lock lacks: ${missing}`)

// the published qcms 0.3.0 leaves out COPYING; this is the one at the revision its
// .cargo_vcs_info.json names (the same bytes as pdfjs-dist's wasm/LICENSE_QCMS)
const qcmsCopying =
  'https://raw.githubusercontent.com/FirefoxGraphics/qcms/5ba6ed804b59273afc37794d5b04d27fb8835e48/COPYING'
for (const c of crates) {
  if (c.name === 'Rust/WASM: qcms@0.3.0')
    c.texts.push({ file: qcmsCopying, text: await fetchText(qcmsCopying) })
  c.texts.push(...sourceNotices(c))
}

writeInventory(
  join(here, 'licenses/pdfjs-qcms-crates-LICENSES.txt'),
  `The Rust crates compiled into pdfjs-dist 6.2.108 (wasm/qcms_bg.wasm), built from\n` +
    `https://github.com/mozilla/pdf.js.qcms at ${commit}\n` +
    `(pdf.js commit e7acffcef36eec7e77ade4f77e5e8ca0639c44d2), with the dependency graph its\n` +
    `build resolved recorded in GladOffice's tools/web-notices/pdfjs-qcms-2ae4ee7-Cargo.lock.\n` +
    `Build and code-generation crates are listed too. Original licence texts retain upstream\n` +
    `ownership.\n\n`,
  crates,
  standardLibrary,
)
