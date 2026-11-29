#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Makes a GLB lighter by re-encoding its pictures (docs/spec/fly-through.md, 4.1, Lighter
 * library models): each embedded picture at most `max` px a side, JPEG where it is opaque
 * and PNG where it has transparency, kept only when smaller than it was. Geometry, materials,
 * animations and everything else stay as they are. Our own code over ImageMagick, a tool of
 * the authoring machine (as the picture tools use it); nothing here runs in the app.
 *   node tools/model-library/lighten-glb.mjs <in.glb> <out.glb> [--max 1024] [--quality 82]
 *   node tools/model-library/lighten-glb.mjs --library [--over 600] [--max 1024] [--dry]
 *   node tools/model-library/lighten-glb.mjs --sync
 * A library run writes each lighter file's size into catalogue.json too (`bytes`); `--sync`
 * only does that, for files that changed without it (fetch the files at their pins first:
 * `node tools/packs/packs.mjs fetch --replace --only models`).
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readCatalogue, syncBytes, writeCatalogue } from './lib/catalogue.mjs'
import { packGlb, parseGlb } from './lib/glb.mjs'
import { writeFileUnshared } from '../packs/unshared.mjs'

const MODELS = fileURLToPath(new URL('../../packages/model-library/files/models/', import.meta.url))
const pad4 = (n) => (n + 3) & ~3

/** whether ImageMagick's `magick` runs here */
export function hasMagick() {
  try {
    execFileSync('magick', ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/** one picture re-encoded: JPEG when opaque, else PNG, at most `max` px a side */
function reencode(bytes, { max, quality, work }) {
  const src = join(work, 'in')
  writeFileSync(src, bytes)
  // ImageMagick's own test: no pixel lets anything through
  const opaque =
    execFileSync('magick', ['identify', '-format', '%[opaque]', src]).toString().trim() === 'True'
  const dst = join(work, opaque ? 'out.jpg' : 'out.png')
  const size = `${max}x${max}>`
  execFileSync(
    'magick',
    opaque
      ? [src, '-resize', size, '-strip', '-quality', String(quality), dst]
      : [src, '-resize', size, '-strip', '-define', 'png:compression-level=9', dst],
  )
  return { bytes: readFileSync(dst), mime: opaque ? 'image/jpeg' : 'image/png' }
}

/** a lighter GLB: its pictures re-encoded, the rest byte for byte */
export function lightenGlb(input, { max = 1024, quality = 82 } = {}) {
  const { json, bin } = parseGlb(input)
  if (!bin || !json.images?.length) return input
  const work = mkdtempSync(join(tmpdir(), 'lighten-glb-'))
  try {
    const replaced = new Map()
    for (const image of json.images) {
      if (image.bufferView == null) continue
      const view = json.bufferViews[image.bufferView]
      const start = view.byteOffset ?? 0
      const old = bin.subarray(start, start + view.byteLength)
      const next = reencode(old, { max, quality, work })
      if (next.bytes.length < old.length) {
        replaced.set(image.bufferView, next.bytes)
        image.mimeType = next.mime
      }
    }
    if (!replaced.size) return input
    // the buffer again, each view in its place, the replaced pictures' views their new bytes
    const parts = []
    let length = 0
    json.bufferViews.forEach((view, index) => {
      const start = view.byteOffset ?? 0
      const bytes = replaced.get(index) ?? bin.subarray(start, start + view.byteLength)
      view.byteOffset = length
      view.byteLength = bytes.length
      parts.push(bytes, Buffer.alloc(pad4(bytes.length) - bytes.length))
      length = pad4(length + bytes.length)
    })
    json.buffers = [{ byteLength: length }]
    return packGlb({ json, bin: Buffer.concat(parts, length) })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const opt = (name, fallback) => {
    const i = args.indexOf(`--${name}`)
    return i >= 0 ? Number(args[i + 1]) : fallback
  }
  const options = { max: opt('max', 1024), quality: opt('quality', 82) }
  const syncCatalogue = () => {
    const catalogue = readCatalogue()
    const changed = syncBytes(catalogue)
    if (changed.length) writeCatalogue(catalogue)
    console.log(`catalogue.json: ${changed.length} size(s) updated`)
  }
  if (args.includes('--sync')) {
    syncCatalogue()
  } else if (args.includes('--library')) {
    const over = opt('over', 600) * 1024
    for (const f of readdirSync(MODELS).filter((f) => f.endsWith('.glb'))) {
      const path = join(MODELS, f)
      if (statSync(path).size <= over) continue
      const before = readFileSync(path)
      const after = lightenGlb(before, options)
      console.log(`${f}\t${before.length}\t${after.length}`)
      if (!args.includes('--dry') && after.length < before.length) {
        // the file may be a link into the shared pack store: never write through it
        writeFileUnshared(path, after)
      }
    }
    if (!args.includes('--dry')) syncCatalogue()
  } else {
    const [input, output] = args.filter(
      (a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'),
    )
    const before = readFileSync(input)
    const after = lightenGlb(before, options)
    writeFileSync(output, after)
    console.log(`${input} ${before.length} -> ${output} ${after.length}`)
  }
}
