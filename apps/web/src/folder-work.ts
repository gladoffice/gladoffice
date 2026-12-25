// SPDX-License-Identifier: Apache-2.0
// Opening a package folder without holding the window (docs/spec/quality.md, Saves and opens
// off the page); loaded with the first folder.
import { packageFormat, type FolderWork } from '@gladoffice/platform/package-formats'
import type { PackageListing } from '@gladoffice/platform/package-entries'
import { createTimedWorker } from '@gladoffice/platform/timed-worker'
import type { FolderJob } from './folder-job'
import { PACKAGE_FORMATS } from './package-formats'

const worker = createTimedWorker<FolderJob, unknown>({
  create: () =>
    typeof Worker === 'undefined'
      ? null
      : new Worker(new URL('./folder.worker.ts', import.meta.url), { type: 'module' }),
  inline: async (job, call) => (await import('./folder-job')).runFolderJob(job, call),
})

async function owned(mimetype: string, listing: PackageListing) {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = ({ data: { what, path } }: MessageEvent<{ what: 'read'; path: string }>) =>
    void (async () => listing[what]?.(path))()
      .then((answer) => ({ answer }))
      .catch((error: unknown) => ({ failed: String(error) }))
      .then((reply) => port1.postMessage(reply))
  const job: FolderJob = { op: 'owned', mimetype, names: listing.names, drive: port2 }
  const reply = worker.run(job, { transfer: [port2] })
  return (reply as Promise<ReadonlySet<string> | null>)
    .finally(() => port1.close())
    .catch(async () => (await packageFormat(mimetype))!.listedEntries(listing)) // says why, in full
}

export const folderWork: FolderWork = {
  format: (mimetype) =>
    Object.hasOwn(PACKAGE_FORMATS, mimetype)
      ? { listedEntries: (listing) => owned(mimetype, listing) }
      : undefined,
  pack: (files) => {
    const transfer = [...new Set([...files.values()].map((bytes) => bytes.buffer as ArrayBuffer))]
    return worker.run({ op: 'pack', files }, { transfer }) as Promise<Uint8Array>
  },
  same: (disk, bytes) => worker.run({ op: 'same', disk, bytes }, {}) as Promise<boolean>,
}
