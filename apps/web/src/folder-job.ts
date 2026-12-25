// SPDX-License-Identifier: Apache-2.0
// The long parts of opening and saving a package folder (folder-work.ts), on the page and in its
// worker.
import { sameEntries } from '@gladoffice/platform/folder-changes'
import type { PackageFormat } from '@gladoffice/platform/package-entries'
import { packPackage, unpackPackage, type PackageFiles } from '@gladoffice/platform/package-folder'
import { packageFormat } from '@gladoffice/platform/package-formats'
import type { CallContext } from '@gladoffice/platform/timed-worker'
import './package-formats'

export type FolderJob =
  | { op: 'pack'; files: PackageFiles }
  | { op: 'same'; disk: Uint8Array; bytes: Uint8Array }
  | { op: 'unpack'; bytes: Uint8Array }
  /** `drive`: the page's end of the listing, asked for one file's bytes or size at a time */
  | { op: keyof PackageFormat; mimetype: string; names: readonly string[]; drive: MessagePort }

export async function runFolderJob(job: FolderJob, call: CallContext) {
  if (job.op === 'same') return sameEntries(job.disk, job.bytes)
  if (job.op === 'unpack') {
    const files = unpackPackage(job.bytes)
    call.transfer([...new Set([...files.values()].map((bytes) => bytes.buffer as ArrayBuffer))])
    return files
  }
  if (job.op === 'pack') {
    const bytes = packPackage(job.files)
    call.transfer([bytes.buffer as ArrayBuffer])
    return bytes
  }
  const { mimetype, names, drive } = job
  const ask = (what: 'read' | 'size') => (path: string) =>
    new Promise<never>((resolve, reject) => {
      drive.onmessage = ({ data }) =>
        'failed' in data ? reject(new Error(data.failed)) : resolve(data.answer as never)
      drive.postMessage({ what, path })
    })
  const format = (await packageFormat(mimetype))!
  return format[job.op]({ names, read: ask('read'), size: ask('size') })
}
