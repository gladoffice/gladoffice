// SPDX-License-Identifier: Apache-2.0
// One call to Drive, as the worker runs it (drive.worker.ts).
import type { CloudError, CloudFile } from '@gladoffice/cloud-storage'
import { googleDrive } from '@gladoffice/cloud-storage/google-drive'
import { contentDigest } from '@gladoffice/platform/content-digest'

/** `kept` and `expected` are digests: the page hashes what it has instead of sending it */
export type DriveJob =
  | { do: 'read'; id: string; kept?: string | undefined }
  | {
      do: 'write'
      file: CloudFile
      bytes: Uint8Array<ArrayBuffer>
      expected?: string[] | undefined
    }

export type DriveCall = DriveJob & { token: string; api: string }

export async function runDriveJob(
  call: DriveCall,
): Promise<{ value: unknown } | { error: string }> {
  const drive = googleDrive({ token: call.token, api: call.api, digest: contentDigest })
  try {
    return {
      value:
        call.do === 'read'
          ? await drive.read(call.id, call.kept)
          : await drive.write(call.file, call.bytes, call.expected),
    }
  } catch (error) {
    return { error: (error as Partial<CloudError>).reason ?? 'failed' }
  }
}
