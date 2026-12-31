// SPDX-License-Identifier: Apache-2.0
/**
 * Downloads the translation engine and its models from Mozilla, each checked against its pin in
 * models.json, and writes them gzipped for the `translate` pack (docs/spec/translate-offline.md,
 * Files). Run at development time only; the app takes them from our own site.
 *
 *   node tools/translate/fetch.mjs <folder> [fr-en en-fr …]
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gzipSync, zstdDecompressSync } from 'node:zlib'

const SITE = 'https://firefox-settings-attachments.cdn.mozilla.net/'
const [out, ...only] = process.argv.slice(2)
if (!out) throw new Error('usage: node tools/translate/fetch.mjs <folder> [fr-en en-fr …]')

const pins = JSON.parse(readFileSync(new URL('models.json', import.meta.url), 'utf8'))
let bytes = 0
for (const { file, size, sha256, from } of pins) {
  const folder = file.includes('/') ? dirname(file) : ''
  if (only.length && folder && !only.includes(folder)) continue
  const target = join(out, `${file}.gz`)
  if (!existsSync(target)) {
    const response = await fetch(SITE + from)
    if (!response.ok) throw new Error(`${from}: ${response.status}`)
    const raw = zstdDecompressSync(Buffer.from(await response.arrayBuffer()))
    const found = createHash('sha256').update(raw).digest('hex')
    if (raw.length !== size || found !== sha256) throw new Error(`${file} is not the pinned file`)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, gzipSync(raw, { level: 9 }))
  }
  bytes += readFileSync(target).length
  console.log(target)
}
console.log(`${(bytes / 1e6).toFixed(1)} MB`)
