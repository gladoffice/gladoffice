// SPDX-License-Identifier: Apache-2.0
// Replacing the running AppImage's file (docs/spec/desktop-electron.md, Updates).
// electron-updater deletes the installed file and then moves the new one from the cache, often
// on another disk: a full disk or a power cut in between leaves no app. Here the whole new file
// lies beside the installed one first, and one rename puts it in place.
import { spawn } from 'node:child_process'
import {
  accessSync,
  constants,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  statfsSync,
} from 'node:fs'
import { chmod, copyFile, open, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

/** The new version beside the installed file until the app quits, one for each account. */
export const stagedPath = (installed: string) =>
  join(dirname(installed), `.${basename(installed)}.${process.getuid!()}.update`)

/** Where electron-updater keeps a download in its cache folder. */
export const pendingFolder = (cache: string) => join(cache, 'pending')

/** Which file lies there, whatever its name: a moved or replaced one is another. */
export function identity(path: string): string | undefined {
  try {
    const { dev, ino } = statSync(path, { bigint: true })
    return `${dev}:${ino}`
  } catch {
    return undefined
  }
}

export function dropStaged(installed: string): void {
  try {
    rmSync(stagedPath(installed), { force: true })
  } catch (error) {
    // never a reason not to start
    console.error('GladOffice: an old update could not be deleted', error)
  }
}

/** Whether the file the app started from (`own`) is still there and its folder lets it be replaced. */
export function replaceable(installed: string, own: string | undefined): boolean {
  try {
    const folder = dirname(installed)
    accessSync(folder, constants.W_OK)
    const { mode, uid } = statSync(folder)
    // a sticky folder (/tmp's kind) takes a new file from anyone, but only the file's or the
    // folder's owner, or root, may rename over an old one
    if (mode & 0o1000 && ![0, uid, statSync(installed).uid].includes(process.getuid!()))
      return false
    return own !== undefined && identity(installed) === own
  } catch {
    return false
  }
}

/**
 * Whether the disks have room for the download in `cache` and its copy beside the installed
 * file, each about as large as that file; true when the system does not say. A download already
 * in the cache is used again or replaced, so it takes no room of its own.
 */
export function roomFor(installed: string, cache: string): boolean {
  try {
    const pending = pendingFolder(cache)
    mkdirSync(pending, { recursive: true })
    const sizes = readdirSync(pending).map((name) => statSync(join(pending, name)).size)
    const held = sizes.reduce((sum, size) => sum + size, 0)
    const { size, dev } = statSync(installed)
    const free = (path: string) => {
      const { bavail, bsize } = statfsSync(path)
      return bavail * bsize
    }
    if (statSync(cache).dev === dev) return free(cache) + held >= 2 * size
    return free(cache) + held >= size && free(dirname(installed)) >= size
  } catch {
    return true
  }
}

/**
 * Copies a download beside the installed file, on the disk before it is answered. The download
 * stays until the app quits: a computer shut down before that would download it again every day.
 */
export async function stage(download: string, installed: string): Promise<string> {
  const staged = stagedPath(installed)
  try {
    await copyFile(download, staged, constants.COPYFILE_FICLONE)
    await chmod(staged, (await stat(installed)).mode | 0o100)
    const file = await open(staged)
    await file.sync().finally(() => file.close())
    return staged
  } catch (error) {
    await rm(staged, { force: true })
    await rm(download, { force: true })
    throw error
  }
}

/** The app quits: the new file takes the installed one's place, and starts if asked. */
export function swapIn(installed: string, own: string | undefined, start: boolean): void {
  try {
    // deleted, moved or replaced by the user meanwhile: what is there now stays
    if (replaceable(installed, own)) renameSync(stagedPath(installed), installed)
    else dropStaged(installed)
  } catch (error) {
    // the old version is untouched, and starts again after Update now
    console.error('GladOffice: the update could not be installed', error)
  }
  if (!start) return
  const env = { ...process.env }
  // unpacked by its runtime, as on a system without FUSE, where the new one needs the same
  if (env.APPDIR?.includes('appimage_extracted_')) env.APPIMAGE_EXTRACT_AND_RUN = '1'
  spawn(installed, [], { detached: true, stdio: 'ignore', env })
    .on('error', (error) => console.error('GladOffice did not start again', error))
    .unref()
}
