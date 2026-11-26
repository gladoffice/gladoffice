// SPDX-License-Identifier: Apache-2.0
/**
 * One-off: a `.glad` of schema 4 or 5 (one `document.json` with every page inline and the
 * app's own fields flat) rewritten as schema 6 (docs/format/glad.md: `document.json` with
 * the page order, a file per page under `pages/`, the `app` objects), as a file or a folder
 * in the form it came in. For our own leftover files and for files an agent or a partner
 * delivered in the old layout; the app reads schema 6 only (owner decision, 2026-11-25).
 * Production tooling only, never part of the app.
 *
 *   node tools/migrate-glad6.mjs <file.glad|folder.glad>...   # in place
 *   node tools/migrate-glad6.mjs --check <path>...            # say which would change
 *
 * The old `document.json` is the model's own shape, so it is read with the model's checks
 * (`parseGladModel`) and written with the real writer, then read back by the real reader.
 */
import '../packages/templates/tools/lib/ts-imports.mjs'
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const { gladEntries, readGladEntries } = await import('@gladoffice/artboard/export/glad-package')
const { parseGladModel } = await import('@gladoffice/artboard/export/gladoffice-file')
const { packPackage, unpackPackage } = await import('@gladoffice/platform/package-folder')
const { toBase64 } = await import('@gladoffice/platform/base64')

/** the media types of the package's extensions (glad-package.ts) */
const TYPES = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  flac: 'audio/flac',
  weba: 'audio/webm',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  glb: 'model/gltf-binary',
  ttf: 'font/ttf',
  otf: 'font/otf',
  gladmusic: 'application/vnd.gladoffice.music+json',
}
const MEDIA_STRING = /"(media\/[0-9a-f]{16}\.([a-z0-9]{1,10}))"/g

/** every file below a folder by its `/` path, dot-files left out */
function readFolder(root, prefix = '', files = new Map()) {
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const path = prefix + entry.name
    if (entry.isDirectory()) readFolder(root, `${path}/`, files)
    else files.set(path, new Uint8Array(readFileSync(join(root, path))))
  }
  return files
}

/**
 * The schema 6 entries of an old package's entries, or null when it is not schema 4 or 5.
 * @param {Map<string, Uint8Array>} entries
 */
async function migrate(entries) {
  const json = entries.get('document.json')
  if (!json) throw new Error('no document.json')
  const text = new TextDecoder().decode(json)
  const old = JSON.parse(text)
  if (old.schema !== 4 && old.schema !== 5) return null
  const inline = text.replace(MEDIA_STRING, (whole, path, ext) => {
    const file = entries.get(path)
    return file && TYPES[ext] ? `"data:${TYPES[ext]};base64,${toBase64(file)}"` : whole
  })
  const doc = parseGladModel({ ...JSON.parse(inline), schema: 6 })
  const next = await gladEntries(doc)
  // the real reader takes what was written, and the document is the same
  const back = await readGladEntries(next)
  if (JSON.stringify(back.pages) !== JSON.stringify(doc.pages)) throw new Error('round trip differs')
  return next
}

const args = process.argv.slice(2)
const check = args[0] === '--check'
const paths = check ? args.slice(1) : args
if (!paths.length) {
  console.error('usage: node tools/migrate-glad6.mjs [--check] <file.glad|folder.glad>...')
  process.exit(2)
}
let failed = false
for (const path of paths) {
  try {
    const folder = statSync(path).isDirectory()
    const entries = folder ? readFolder(path) : unpackPackage(new Uint8Array(readFileSync(path)))
    const next = await migrate(entries)
    if (!next) {
      console.log(`${path}: not schema 4 or 5, left as it is`)
      continue
    }
    if (check) {
      console.log(`${path}: would become schema 6`)
      continue
    }
    if (folder) {
      // the old document.json is rewritten and the page files are added; media keep their names
      for (const [name, bytes] of next) {
        mkdirSync(dirname(join(path, name)), { recursive: true })
        writeFileSync(join(path, name), bytes)
      }
    } else writeFileSync(path, packPackage(next))
    console.log(`${path}: schema 6, ${[...next.keys()].filter((n) => n.startsWith('pages/')).length} page files`)
  } catch (error) {
    failed = true
    console.error(`${path}: ${error instanceof Error ? error.message : error}`)
  }
}
process.exit(failed ? 1 : 0)
