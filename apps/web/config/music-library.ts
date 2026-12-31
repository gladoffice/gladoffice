// SPDX-License-Identifier: Apache-2.0
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { readLibraryIndex } from '../../../tools/svg-assets/lib/library-index.mjs'

/**
 * Where a build writes the music library (docs/spec/music-library.md, Served files): with
 * its own origin (`musicUrl`, `GLADOFFICE_MUSIC_URL`) into `dist-music/` beside `dist/`, the
 * folder uploaded to the R2 bucket; else into the template files' (`templateFiles`, the
 * template site or the main site's own `templates/`) `music/` folder.
 */
export function musicLibraryOut(
  repoRoot: string,
  templateFiles: string,
  musicUrl: string | undefined,
): string {
  return musicUrl ? resolve(repoRoot, 'dist-music') : resolve(templateFiles, 'music')
}

/**
 * The music library's files, copied as they are into `outDir` (`musicLibraryOut`). No
 * build turns them into modules. Returns the number of files.
 */
export function writeMusicLibrary(libraryFolder: string, outDir: string): number {
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  cpSync(libraryFolder, outDir, { recursive: true })
  return readdirSync(outDir, { recursive: true, withFileTypes: true }).filter((entry) =>
    entry.isFile(),
  ).length
}

/**
 * The SVG editor's sample files (`apps/svg/samples/files`), copied as they are into
 * `outDir`, the template files' `svg/` folder (docs/spec/svg-editor.md, Samples); nothing
 * while there are none. Returns the number of files.
 */
export function writeSvgSamples(samplesFolder: string, outDir: string): number {
  if (!existsSync(samplesFolder)) {
    rmSync(outDir, { recursive: true, force: true })
    return 0
  }
  return writeMusicLibrary(samplesFolder, outDir)
}

/**
 * The SVG asset library (`apps/svg/library`, the `svg-library` pack), copied into
 * `outDir`, the template files' `svg/library/` folder, after the samples
 * (docs/spec/svg-asset-library.md, 14); nothing while the pack is not fetched. Returns the
 * number of files.
 */
export function writeSvgLibrary(libraryFolder: string, outDir: string): number {
  if (!existsSync(libraryFolder) || !readdirSync(libraryFolder).length) {
    rmSync(outDir, { recursive: true, force: true })
    return 0
  }
  return writeMusicLibrary(libraryFolder, outDir)
}

/**
 * Each SVG library bundle's pack, from packs.json (`animals--flat-cut` →
 * `svg-library-20261117s-06`): what a library asset records as its `assetPack`
 * (svg-asset-library.md, 13 Provenance); none without packs.json.
 */
export function svgLibraryPacks(repoRoot: string): Record<string, string> {
  const packs: Record<string, string> = {}
  try {
    const lock = JSON.parse(readFileSync(join(repoRoot, 'packs.json'), 'utf8'))
    for (const [path, pin] of Object.entries<unknown[]>(lock?.files ?? {})) {
      const bundle = /^apps\/svg\/library\/bundles\/([^/]+)\.json$/.exec(path)?.[1]
      if (bundle && typeof pin[2] === 'string') packs[bundle] = pin[2].replace(/\.tar$/, '')
    }
  } catch {
    // no packs.json: no packs
  }
  return packs
}

/**
 * The ready motions of each library asset that has its own, by asset id: the Motion menu's
 * (svg-asset-library.md, 10), which so needs no index; none without the pack.
 */
export function svgLibraryMotions(libraryFolder: string): Record<string, string[]> {
  try {
    const index = JSON.parse(readFileSync(join(libraryFolder, 'index.json'), 'utf8'))
    const assets: { id: string; motions?: string[] }[] = readLibraryIndex(index)?.assets ?? []
    return Object.fromEntries(
      assets.flatMap(({ id, motions }) => (motions?.length ? [[id, motions]] : [])),
    )
  } catch {
    return {}
  }
}

/**
 * How many assets the SVG asset library's index lists (Home's SVG Vector card adds them to
 * the samples, svg-editor.md, SVG assets); 0 without the pack or with a broken index.
 */
export function svgLibraryCount(libraryFolder: string): number {
  try {
    const index = JSON.parse(readFileSync(join(libraryFolder, 'index.json'), 'utf8'))
    return readLibraryIndex(index)?.assets.length ?? 0
  } catch {
    return 0
  }
}
