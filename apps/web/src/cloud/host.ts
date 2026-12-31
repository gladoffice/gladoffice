// SPDX-License-Identifier: Apache-2.0
// What a Drive file's handle asks of the shell (packages/platform/src/cloud-handle.ts).
import { type CloudHost, PlatformError, isPlatformCancellation } from '@gladoffice/platform'
import {
  type CloudContent,
  CloudError,
  type CloudFile,
  type CloudReason,
} from '@gladoffice/cloud-storage'
import { contentDigest } from '@gladoffice/platform/content-digest'
import { runWorkerTask } from '@gladoffice/platform/worker-task'
import type { DriveCall, DriveJob } from './drive-job'
import { cloudHere } from './here'
import { en } from './locales/en'
import { DRIVE, accessToken, signOut } from './session'
import { cloudText } from './strings.svelte'

const reasonOf = (error: unknown): CloudReason => {
  const said = (error as Partial<CloudError>).reason ?? (error as Error).message
  return said === 'changed' || `cloudError_${said}` in en ? (said as CloudReason) : 'failed'
}

/** one job in a worker of its own, which a cancel ends */
const inWorker = <T>(message: DriveCall, signal?: AbortSignal) =>
  runWorkerTask<{ value: T }>(
    new Worker(new URL('./drive.worker.ts', import.meta.url), { type: 'module' }),
    message,
    { ...(signal ? { signal } : {}), failure: 'offline' },
  )

async function call<T>(job: DriveJob, signal?: AbortSignal): Promise<T> {
  for (let again = false; ; again = true) {
    const message: DriveCall = { ...job, token: await accessToken(), api: cloudHere!.api }
    try {
      const done = cloudHere!.desktop
        ? (await import('./desktop')).inApp(message, signal)
        : inWorker<T>(message, signal)
      return (await done).value as T
    } catch (error) {
      if (signal?.aborted) throw error
      const reason = reasonOf(error)
      if (reason === 'signed-out') {
        signOut()
        if (!again) continue
      }
      throw new CloudError(reason)
    }
  }
}

/** What went wrong with Drive, for a notice: in the user's words, with nothing to report. */
export function driveError(error: unknown, more = ''): unknown {
  if (isPlatformCancellation(error)) return error
  const cloud = reasonOf(error)
  const detail = `${cloudText(`cloudError_${cloud}` as keyof typeof en)}${more}`
  const told = new PlatformError(`${DRIVE}: ${cloud}`, 'io-error', DRIVE, {
    params: { detail, cloud },
  })
  return Object.assign(told, { input: true })
}

export const read: CloudHost['read'] = async (id, kept, signal) => {
  try {
    const known = kept && (await contentDigest(kept))
    return await call<CloudContent | undefined>({ do: 'read', id, kept: known }, signal)
  } catch (error) {
    throw driveError(error)
  }
}

export const newId = () => call<string>({ do: 'new-id' })

export const write: CloudHost['write'] = async (file, bytes, expected) => {
  try {
    return await call<CloudFile>({
      do: 'write',
      file,
      bytes: bytes as Uint8Array<ArrayBuffer>,
      expected: expected && (await Promise.all(expected.map(contentDigest))),
    })
  } catch (error) {
    if (reasonOf(error) === 'changed')
      throw new PlatformError(
        `${file.name} was changed in ${DRIVE} since it was opened here.`,
        'changed-on-disk',
        'Save file',
        { params: { name: file.name, cloud: 'changed', id: file.id } },
      )
    throw driveError(error, ` ${cloudText('cloudKept')}`)
  }
}
