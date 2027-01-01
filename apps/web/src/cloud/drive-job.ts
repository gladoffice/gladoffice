// SPDX-License-Identifier: Apache-2.0
// One call to Drive, as the worker runs it (drive.worker.ts), or the desktop app (desktop.ts).
import type { CloudError, CloudFile } from '@gladoffice/cloud-storage'
import { googleDrive } from '@gladoffice/cloud-storage/google-drive'
import { contentDigest } from '@gladoffice/platform/content-digest'

/** `kept` and `expected` are digests: the page hashes what it has instead of sending it */
export type DriveJob =
  | { do: 'read'; id: string; kept?: string | undefined }
  | { do: 'new-id' }
  | {
      do: 'write'
      file: CloudFile
      bytes: Uint8Array<ArrayBuffer>
      expected?: string[] | undefined
    }

export type DriveCall = DriveJob & { token: string; api: string }

export async function runDriveJob(
  call: DriveCall,
  send: typeof fetch = fetch,
): Promise<{ value: unknown } | { error: string }> {
  const drive = googleDrive({
    token: call.token,
    api: call.api,
    digest: contentDigest,
    fetch: send,
  })
  try {
    if (call.do === 'read') return { value: await drive.read(call.id, call.kept) }
    if (call.do === 'new-id') return { value: await drive.newId() }
    return { value: await drive.write(call.file, call.bytes, call.expected) }
  } catch (error) {
    return { error: (error as Partial<CloudError>).reason ?? 'failed' }
  }
}
