// SPDX-License-Identifier: Apache-2.0
// The desktop app's pinned list of our sites' files (docs/spec/desktop.md, Offline mode): every
// file the build wrote for the template, picture and font sites and each model piece the app
// downloads on use, with its size and SHA-256, so the app checks what it keeps against its
// own build and never against a list from the same server. app-web.mjs --desktop writes it.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

export const OFFLINE_LIST = 'desktop-offline.json'

function* walk(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) yield* walk(path)
    else if (entry.isFile()) yield path
  }
}

const numbered = (name, n) => (n ? `${name}${n}` : name)

/** The list for the sites the build was made for (`appSites`), from the folders beside `dist`. */
export function offlineList({ dist, sites }) {
  const beside = (name) => resolve(dist, '..', name)
  const folders = [
    [beside('dist-tmpl'), sites.templates],
    ...sites.images.map((url, n) => [beside(numbered('dist-img', n)), url]),
    ...sites.fonts.map((url, n) => [beside(numbered('dist-font', n)), url]),
  ]
  const files = {}
  for (const [folder, site] of folders) {
    if (!site || !existsSync(folder)) continue
    for (const path of walk(folder)) {
      const name = relative(folder, path).replaceAll('\\', '/')
      // the host's own rules, not a file it serves; and the spelling dictionaries, which
      // Chromium downloads past the offline store and keeps itself
      if (name === '_headers' || name.startsWith('dict/')) continue
      // a family's zip, which only a style prompt names, for tools outside the app
      if (/^([^/]+)\/\1-[^/]+\.zip$/.test(name)) continue
      const bytes = readFileSync(path)
      files[new URL(name, site).href] = [
        bytes.length,
        createHash('sha256').update(bytes).digest('hex'),
      ]
    }
  }
  const cutout = join(dist, 'cutout')
  if (sites.models && existsSync(cutout))
    for (const hash of readdirSync(cutout)) {
      const downloads = join(cutout, hash, 'downloads.json')
      if (!existsSync(downloads)) continue
      for (const [name, pieces] of Object.entries(JSON.parse(readFileSync(downloads, 'utf8')))) {
        // the larger models come only when asked for, one by one (docs/spec/desktop.md)
        if (name.startsWith('larger/')) continue
        for (const { url, size, sha256 } of pieces)
          files[new URL(url, sites.models).href] = [size, sha256]
      }
    }
  return { version: 1, pictures: sites.images.map((url) => new URL(url).origin), files }
}
