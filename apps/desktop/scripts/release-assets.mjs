// SPDX-License-Identifier: Apache-2.0
// Collects one build's release assets (docs/spec/desktop.md, Release assets;
// docs/spec/desktop-electron.md, Updates): the packages electron-builder wrote under the names
// in release-assets.json (its artifactName), each update package's `.minisig` once the release
// workflow has signed it, and electron-updater's latest*.yml, which must name only those
// assets. The names carry no version, so .../releases/latest/download/<name> never changes.
//
//   node scripts/release-assets.mjs <electron-builder output dir> <out dir>
import { copyFileSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const RELEASE_ASSETS = Object.freeze(
  Object.fromEntries(
    Object.entries(
      JSON.parse(readFileSync(new URL('../release-assets.json', import.meta.url), 'utf8')),
    ).filter(([key]) => !key.startsWith('$')),
  ),
)

/** electron-updater's feed files, one per system. */
const FEEDS = /^latest(?:-linux|-mac)?\.yml$/

/** [from, to] pairs for the assets present in `dir`. */
export function releaseCopies(dir, outDir) {
  const names = readdirSync(dir)
  const assets = Object.values(RELEASE_ASSETS).filter((name) => names.includes(name))
  if (!assets.length) throw new Error(`No desktop packages in ${dir}`)
  const copies = []
  for (const name of assets) {
    copies.push([join(dir, name), join(outDir, name)])
    if (names.includes(`${name}.minisig`))
      copies.push([join(dir, `${name}.minisig`), join(outDir, `${name}.minisig`)])
  }
  for (const feed of names.filter((name) => FEEDS.test(name))) {
    // electron-builder writes `url:` and `path:` lines; each must be an asset of this build
    const named = [...readFileSync(join(dir, feed), 'utf8').matchAll(/(?:url|path): (\S+)/g)]
    for (const [, file] of named)
      if (!assets.includes(file)) throw new Error(`${feed} names ${file}, which is not an asset`)
    copies.push([join(dir, feed), join(outDir, feed)])
  }
  return copies
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, outDir] = process.argv.slice(2)
  if (!dir || !outDir) {
    console.error('Usage: node scripts/release-assets.mjs <electron-builder output dir> <out dir>')
    process.exit(2)
  }
  mkdirSync(outDir, { recursive: true })
  for (const [from, to] of releaseCopies(dir, outDir)) {
    copyFileSync(from, to)
    console.log(`${from} -> ${to}`)
  }
}
