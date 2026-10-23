// SPDX-License-Identifier: Apache-2.0
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs'

/**
 * The music library's files (docs/spec/music-library.md, Served files), copied as they
 * are into the template files' `music/` folder: the template site's, or the main site's
 * own `templates/music/`. No build turns them into modules. Returns the number of files.
 */
export function writeMusicLibrary(libraryFolder: string, outDir: string): number {
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  cpSync(libraryFolder, outDir, { recursive: true })
  return readdirSync(outDir, { recursive: true, withFileTypes: true }).filter((entry) =>
    entry.isFile(),
  ).length
}
