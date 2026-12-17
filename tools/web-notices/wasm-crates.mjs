// SPDX-License-Identifier: Apache-2.0
// What the inventories of prebuilt Rust WASM share (resvg-crates.mjs, qcms-crates.mjs): the
// crate paths a binary names, the notices inside crate sources, and the inventory file.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative } from 'node:path'
import { requireLicense } from '../gen-web-notices.mjs'

export const crateId = (c) => c.name.replace(/^Rust\/WASM: /, '')

/** The registry crates a binary's panic paths name that the inventory lacks. */
export const unlistedCrates = (wasm, crates) => {
  const names = new Set(crates.map(crateId))
  return [...wasm.matchAll(/registry\/src\/[^/]+\/([\w-]+)-(\d+\.\d+\.\d+)\//g)]
    .map(([, name, version]) => `${name}@${version}`)
    .filter((crate) => !names.has(crate))
}

export const mit = (holder) => `MIT License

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

export const fetchText = async (url) => {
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
export function sourceNotices(c) {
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

/** Writes the crates and then the standard library, and prints the sha256 for provenance.json. */
export function writeInventory(out, header, crates, standardLibrary) {
  const text =
    header +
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
}
