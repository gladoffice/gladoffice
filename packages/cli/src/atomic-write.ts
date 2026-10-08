// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: moved from electron-utils; kept atomicWriteFile only.
import { randomBytes } from 'node:crypto'
import { open, rename, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

/** Transient Windows codes: antivirus/indexer briefly locks the rename target. */
const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])
const RENAME_RETRY_DELAYS_MS = [50, 100, 200, 400]

/**
 * Codes a refused fsync may surface with inside cloud-sync folders, under AV
 * locks or on filesystems without fsync. The bytes are already written, so a
 * refused flush only weakens power-loss durability and must not fail the save.
 */
const TOLERATED_SYNC_CODES = new Set(['EPERM', 'EACCES', 'EBUSY', 'EINVAL', 'ENOSYS'])

const errorCode = (error: unknown) => (error as NodeJS.ErrnoException).code ?? ''
const isRetryableRename = (error: unknown) => RETRYABLE_RENAME_CODES.has(errorCode(error))
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const tempPathBeside = (filePath: string) =>
  join(dirname(filePath), `.${basename(filePath)}.${randomBytes(6).toString('hex')}.tmp`)

async function syncFileBestEffort(path: string): Promise<void> {
  let handle
  try {
    handle = await open(path, 'r+')
  } catch (error) {
    if (TOLERATED_SYNC_CODES.has(errorCode(error))) return
    throw error
  }
  try {
    await handle.sync()
  } catch (error) {
    if (!TOLERATED_SYNC_CODES.has(errorCode(error))) throw error
  } finally {
    await handle.close()
  }
}

/**
 * Same-dir temp file, best-effort fsync, then rename, so neither a crash
 * mid-write nor a power loss right after the rename can leave the target
 * truncated. Rename-over-existing fails transiently on Windows under
 * Defender/indexer locks (retry with backoff), and permanently on network
 * mounts — a gvfs SMB share refuses it with EEXIST, outside the retry set,
 * which made every Docs/Sheets save fail where a plain write succeeded
 * (#1877). Either way the save publishes through an in-place fallback write:
 * losing atomicity for that one save beats failing a save the previous plain
 * writeFileSync would have completed.
 */
export async function atomicWriteFile(filePath: string, data: Buffer): Promise<void> {
  const tmp = tempPathBeside(filePath)
  try {
    await writeFile(tmp, data)
    await syncFileBestEffort(tmp)
  } catch (error) {
    await unlink(tmp).catch(() => {})
    throw error
  }
  try {
    await renameWithRetry(tmp, filePath)
    return
  } catch {
    // any publish failure lands on the in-place fallback below
  }
  // Keep the completed temp until the fallback lands: if that write fails
  // or the process dies, the new bytes still exist somewhere on disk.
  await writeFile(filePath, data)
  await unlink(tmp).catch(() => {})
}

/** Publish a completed temp file over the target, retrying the transient
 *  Windows rename locks; any other failure propagates to the caller, whose
 *  in-place fallback publishes the save without the atomic replace. */
async function renameWithRetry(tmp: string, filePath: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(tmp, filePath)
      return
    } catch (error) {
      if (!isRetryableRename(error) || attempt >= RENAME_RETRY_DELAYS_MS.length) throw error
      await sleep(RENAME_RETRY_DELAYS_MS[attempt] ?? 0)
    }
  }
}
