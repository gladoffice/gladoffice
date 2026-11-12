// SPDX-License-Identifier: Apache-2.0
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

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
