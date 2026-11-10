// SPDX-License-Identifier: Apache-2.0
// Copies the Tauri bundles of one build to the release asset names in
// release-assets.json (docs/spec/desktop.md, Release assets), so the download links
// .../releases/latest/download/<name> never change between versions.
//
//   node scripts/release-assets.mjs <bundle dir> <out dir>
//
// <bundle dir> is Tauri's `target/[<triple>/]release/bundle`. Each kind found there must
// be exactly one file; kinds not built (Windows on Linux) are skipped. Prints the copies.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const RELEASE_ASSETS = Object.freeze(
  Object.fromEntries(
    Object.entries(
      JSON.parse(readFileSync(new URL('../release-assets.json', import.meta.url), 'utf8')),
    ).filter(([key]) => !key.startsWith('$')),
  ),
)

/** Where Tauri writes each kind, and how its file ends. */
const KINDS = {
  'linux-appimage': ['appimage', '.AppImage'],
  'linux-deb': ['deb', '.deb'],
  'windows-setup': ['nsis', '-setup.exe'],
}

/** [from, to] pairs for the bundles present under `bundleDir`. */
export function releaseCopies(bundleDir, outDir) {
  const copies = []
  for (const [kind, [folder, suffix]] of Object.entries(KINDS)) {
    const dir = join(bundleDir, folder)
    if (!existsSync(dir)) continue
    const found = readdirSync(dir).filter((name) => name.endsWith(suffix))
    if (found.length !== 1)
      throw new Error(
        `Expected one ${suffix} in ${dir}, found ${found.length}: ${found.join(', ')}`,
      )
    copies.push([join(dir, found[0]), join(outDir, RELEASE_ASSETS[kind])])
    // the updater's signature, made when the release workflow gives the signing key
    // (docs/spec/desktop.md, Updates)
    if (existsSync(join(dir, `${found[0]}.sig`)))
      copies.push([join(dir, `${found[0]}.sig`), join(outDir, `${RELEASE_ASSETS[kind]}.sig`)])
  }
  if (!copies.length) throw new Error(`No desktop bundles in ${bundleDir}`)
  return copies
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [bundleDir, outDir] = process.argv.slice(2)
  if (!bundleDir || !outDir) {
    console.error('Usage: node scripts/release-assets.mjs <bundle dir> <out dir>')
    process.exit(2)
  }
  mkdirSync(outDir, { recursive: true })
  for (const [from, to] of releaseCopies(bundleDir, outDir)) {
    copyFileSync(from, to)
    console.log(`${from} -> ${to}`)
  }
}
