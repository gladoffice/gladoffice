// SPDX-License-Identifier: Apache-2.0
/**
 * Poly Haven models (polyhaven.com, every asset CC0) through the public API
 * (api.polyhaven.com): the 1k glTF with its .bin and textures, downloaded into a folder
 * per model and packed into one GLB.
 */
import { readFileSync } from 'node:fs'
import { join, normalize, sep } from 'node:path'
import { download, getJson, getText } from '../lib/net.mjs'

const API = 'https://api.polyhaven.com'
const LICENCE_URL = 'https://polyhaven.com/license'
export const assetUrl = (id) => `https://polyhaven.com/a/${id}`

const TAG_CORRECTIONS = new Map([
  ['celler', 'cellar'],
  ['fruitbowl', 'fruit bowl'],
  ['oldfashioned', 'old-fashioned'],
  ['potplant', 'pot plant'],
])

export const correctTag = (tag) => TAG_CORRECTIONS.get(tag.toLowerCase().trim()) ?? tag

/** Every model's metadata, by asset id. */
export const listModels = () => getJson(`${API}/assets?type=models`)

/** The asset's 1k glTF files: { gltf: { url, size, md5 }, include: { path: { url, size, md5 } } }. */
export async function modelFiles(id) {
  const files = await getJson(`${API}/files/${encodeURIComponent(id)}`)
  const entry = files?.gltf?.['1k']?.gltf
  if (!entry?.url) return null
  return { gltf: entry, include: entry.include ?? {} }
}

/** The bytes the 1k glTF and everything it includes take. */
export const filesBytes = (files) =>
  files.gltf.size + Object.values(files.include).reduce((sum, file) => sum + file.size, 0)

/** The licence page as text, when it says every asset is CC0. */
export async function licenceText() {
  const html = await getText(LICENCE_URL)
  const text = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
  const start = text.search(/\bCC0\b/)
  if (start < 0 || !/public domain/i.test(text)) throw new Error(`${LICENCE_URL} does not say CC0`)
  // the paragraphs about the licence, without the site's terms of service
  const end = text.search(/Terms of Service/i)
  const excerpt = text.slice(Math.max(0, start - 400), end > start ? end : start + 2000).trim()
  return `${LICENCE_URL}\n\n${excerpt}\n`
}

/**
 * Downloads a model's 1k glTF files into `dir` (kept for the next run). Returns the
 * glTF JSON and a resolver for the files it names.
 */
export async function downloadModel(files, dir) {
  const inside = (rel) => {
    const path = normalize(join(dir, rel))
    if (!path.startsWith(normalize(dir) + sep)) throw new Error(`${rel} leaves the folder`)
    return path
  }
  const gltfPath = inside('model.gltf')
  await download(files.gltf.url, gltfPath, { size: files.gltf.size, md5: files.gltf.md5 })
  for (const [rel, file] of Object.entries(files.include))
    await download(file.url, inside(rel), { size: file.size, md5: file.md5 })
  const json = JSON.parse(readFileSync(gltfPath, 'utf8'))
  const known = new Set(Object.keys(files.include))
  const resolve = (uri) => (known.has(uri) ? readFileSync(inside(uri)) : null)
  return { json, resolve }
}
