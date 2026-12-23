// SPDX-License-Identifier: Apache-2.0
// Replacing the running AppImage's file (docs/spec/desktop-electron.md, Updates).
// electron-updater deletes the installed file and then moves the new one from the cache, often
// on another disk: a full disk or a power cut in between leaves no app. Here the whole new file
// lies beside the installed one first, and one rename puts it in place.
import { spawn } from 'node:child_process'
import { accessSync, constants, renameSync, rmSync } from 'node:fs'
import { chmod, copyFile, open, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

/** The new version beside the installed file until the app quits. */
export const stagedPath = (installed: string) =>
  join(dirname(installed), `.${basename(installed)}.update`)

export function dropStaged(installed: string): void {
  try {
    rmSync(stagedPath(installed), { force: true })
  } catch (error) {
    // never a reason not to start
    console.error('GladOffice: an old update could not be deleted', error)
  }
}

/** Whether the installed file's folder takes a new file. */
export function replaceable(installed: string): boolean {
  try {
    accessSync(dirname(installed), constants.W_OK)
    return true
  } catch {
    return false
  }
}

/** Moves a download beside the installed file, on the disk before it is answered. */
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
    throw error
  } finally {
    await rm(download, { force: true })
  }
}

/** The app quits: the new file takes the installed one's place, and starts if asked. */
export function swapIn(installed: string, start: boolean): void {
  try {
    renameSync(stagedPath(installed), installed)
  } catch (error) {
    // the old version is untouched, and starts again after Update now
    console.error('GladOffice: the update could not be installed', error)
  }
  if (!start) return
  spawn(installed, [], { detached: true, stdio: 'ignore' })
    .on('error', (error) => console.error('GladOffice did not start again', error))
    .unref()
}
