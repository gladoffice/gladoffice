#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Moves the 3D models a template embeds to library references (docs/spec/fly-through.md, 4.1,
 * Library models in templates): each embedded GLB (a model fly-through's, a space object's or a 3D
 * model element's `src`) whose bytes are a model of the library (the same SHA-256 as one of
 * `packages/model-library/files/models/*.glb`) becomes `model:<id>`; one that is not in the
 * library is listed and left as it is. The file's text is edited in place, so its layout stays.
 *   node tools/models-to-library.mjs (--all | <id…>) [--dry]
 */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  forEachModelSource,
  MODEL_FILES,
  MODEL_REF,
  modelRefId,
} from '../scripts/model-sources.mjs'

const TEMPLATES = fileURLToPath(new URL('../templates/', import.meta.url))
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** the library's models by the SHA-256 of their bytes */
export function libraryHashes(dir = MODEL_FILES) {
  const out = new Map()
  for (const f of readdirSync(dir))
    if (f.endsWith('.glb')) out.set(sha(readFileSync(join(dir, f))), f.slice(0, -'.glb'.length))
  return out
}

/** the template's text with its library models referenced, and the embedded ones left */
export function referenceModels(text, hashes) {
  const t = JSON.parse(text)
  let out = text
  const moved = []
  const left = []
  forEachModelSource(t, ({ holder }) => {
    const src = holder.src
    if (modelRefId(src) !== undefined || !src.startsWith('data:')) return
    const comma = src.indexOf(',')
    const id = hashes.get(sha(Buffer.from(src.slice(comma + 1), 'base64')))
    if (!id) return left.push(src.length)
    out = out.split(JSON.stringify(src)).join(JSON.stringify(`${MODEL_REF}${id}`))
    moved.push(id)
  })
  return { text: out, moved, left }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const dry = args.includes('--dry')
  const ids = args.includes('--all')
    ? readdirSync(TEMPLATES)
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -'.json'.length))
    : args.filter((a) => !a.startsWith('--'))
  const hashes = libraryHashes()
  let changed = 0
  for (const id of ids) {
    const file = join(TEMPLATES, `${id}.json`)
    const text = readFileSync(file, 'utf8')
    if (!text.includes('data:model/')) continue
    const result = referenceModels(text, hashes)
    for (const m of result.moved) console.log(`${id}: model:${m}`)
    for (const n of result.left)
      console.log(`${id}: an embedded model of ${n} characters is not in the library`)
    if (result.moved.length && !dry) {
      writeFileSync(file, result.text)
      changed++
    }
  }
  console.log(`${changed} template(s) ${dry ? 'would change' : 'changed'}`)
}
