// SPDX-License-Identifier: Apache-2.0
// Paths compared as the system the app runs on compares them, with the system passed in so the
// rules are tested for Windows and macOS on any runner (desktop-file-access.md, Granted paths).
import path from 'node:path'

export const pathsFor = (platform: string) => (platform === 'win32' ? path.win32 : path.posix)

/**
 * The system's own separators, no trailing one but a root's (`C:\`, `\\server\share\`, `/`),
 * Windows' long form (`\\?\`) as the plain one, and letter case folded where file names are
 * case-insensitive by default (Windows, macOS; macOS also takes é composed or not as one).
 * Loose on purpose: a case-sensitive volume there may hold two names this makes one; only
 * folders the user made can gain from that (the cloud folders' exception in dialogs.ts).
 */
export function comparable(given: string, platform: string): string {
  const { normalize, parse, sep } = pathsFor(platform)
  const plain =
    platform === 'win32' ? given.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '') : given
  const normal = normalize(plain)
  const bare = normal.endsWith(sep) && normal !== parse(normal).root ? normal.slice(0, -1) : normal
  if (platform === 'darwin') return bare.normalize('NFC').toLowerCase()
  return platform === 'win32' ? bare.toLowerCase() : bare
}

export function within(child: string, folder: string, platform: string): boolean {
  const { sep } = pathsFor(platform)
  const [at, dir] = [comparable(child, platform), comparable(folder, platform)]
  return at === dir || at.startsWith(dir.endsWith(sep) ? dir : dir + sep)
}
