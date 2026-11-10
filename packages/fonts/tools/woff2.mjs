// SPDX-License-Identifier: Apache-2.0
// Writes a WOFF2 file beside every bundled metric-compatible TrueType face
// (docs/spec/fonts.md, Bundled metric-compatible faces): browsers draw the WOFF2 file,
// the PDF exports embed the TrueType one. Google's encoder (woff2-encoder, a dev
// dependency) with Brotli; lossless, so packages/fonts/tests/bundled-woff2.test.ts finds
// the same glyphs, advances, line metrics and tables. Run from the repository root:
//   node packages/fonts/tools/woff2.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { compress } from 'woff2-encoder'

const REPO = resolve(import.meta.dirname, '..', '..', '..')
const FOLDERS = ['packages/ui/src/fonts', 'apps/docs/src/renderer/fonts']

for (const folder of FOLDERS) {
  for (const file of readdirSync(join(REPO, folder))
    .filter((name) => name.endsWith('.ttf'))
    .sort()) {
    const source = join(REPO, folder, file)
    const target = source.replace(/\.ttf$/, '.woff2')
    const ttf = readFileSync(source)
    const woff2 = await compress(ttf)
    writeFileSync(target, woff2)
    console.log(`${relative(REPO, target)}: ${ttf.length} -> ${woff2.length} bytes`)
  }
}
