// SPDX-License-Identifier: Apache-2.0
/**
 * Kenney kits (kenney.nl, CC0): the kit's zip through the site's own download link, its
 * License.txt checked, and the picked models packed into self-contained GLBs.
 */
import { closeSync, existsSync, openSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { download, getJson, getText } from '../lib/net.mjs'

export const kitUrl = (kit) => `https://kenney.nl/assets/${kit}`

/** Downloads a kit's zip into `dir` unless it is there. Returns its path. */
export async function downloadKit(kit, dir) {
  const dest = join(dir, `kenney_${kit}.zip`)
  if (existsSync(dest)) return dest
  const cookies = new Map()
  const page = await getText(kitUrl(kit), { cookies })
  const id = /data-download-id=['"]([0-9a-f]+)['"]/.exec(page)?.[1]
  if (!id) throw new Error(`${kit}: no download on ${kitUrl(kit)}`)
  const headers = { Referer: kitUrl(kit) }
  const link = await getJson(`https://kenney.nl/download-link/${id}`, { headers, cookies })
  if (!link?.url?.startsWith('https://kenney.nl/')) throw new Error(`${kit}: no download link`)
  await download(link.url, dest, { headers, cookies })
  return dest
}

let fileZip
/** The zip's entries we may read: the licence and the GLB/glTF models and their files. */
export async function readKit(zipPath, caps) {
  // the TypeScript reader through tsx, as the template importer loads it (Node 22.12 has no
  // module.registerHooks)
  fileZip ??= import('tsx/esm/api')
    .then(({ tsImport }) => tsImport('@gladoffice/platform/file-zip', import.meta.url))
    .catch((error) => {
      // a failed load is tried again on the next call
      fileZip = undefined
      throw error
    })
  const { readZipFile } = await fileZip
  const wanted = (name) =>
    /(^|\/)License\.txt$/i.test(name) ||
    /\/(GLB|GLTF) format\//i.test(name) ||
    /^Models\/.*\.(glb|gltf|bin|png|jpe?g|webp)$/i.test(name)
  const fd = openSync(zipPath, 'r')
  try {
    const limits = caps
      ? { maxParts: caps.count, maxPartBytes: caps.entry, maxTotalBytes: caps.total }
      : undefined
    const files = readZipFile(fd, limits, (name, size) => wanted(name) && size < 64 * 1024 * 1024)
    return new Map(
      Object.entries(files).map(([name, bytes]) => [
        name,
        Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      ]),
    )
  } finally {
    closeSync(fd)
  }
}

/** The kit's licence text, when it dedicates the kit to the public domain with CC0. */
export function kitLicence(files) {
  const entry = [...files.keys()].find((name) => /(^|\/)License\.txt$/i.test(name))
  if (!entry) throw new Error('no License.txt')
  const text = files.get(entry).toString('utf8')
  if (!/Creative Commons Zero|CC0/i.test(text) || !/publicdomain\/zero/i.test(text))
    throw new Error('License.txt does not say CC0')
  if (/CC[- ]BY|attribution is required|must (credit|attribute)/i.test(text))
    throw new Error('License.txt asks for attribution')
  return text.replace(/\r*\n|\r/g, '\n')
}

/**
 * The kit's models in GLB or glTF form, by file stem: { path, stem }. GLB wins over glTF
 * when a kit has both.
 */
export function kitModels(files) {
  const models = new Map()
  for (const name of [...files.keys()].sort()) {
    const match = /^(.*\/)?([^/]+)\.(glb|gltf)$/i.exec(name)
    if (!match || !/(GLB|GLTF) format\//i.test(name)) continue
    const stem = match[2]
    const previous = models.get(stem)
    if (!previous || (/\.glb$/i.test(name) && !/\.glb$/i.test(previous))) models.set(stem, name)
  }
  return models
}

/** Resolves a model's relative file names inside the zip. */
export const kitResolver = (files, modelPath) => (uri) => {
  const path = posix.normalize(posix.join(dirname(modelPath), uri))
  return files.get(path) ?? null
}
