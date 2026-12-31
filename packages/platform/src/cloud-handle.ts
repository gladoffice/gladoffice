// SPDX-License-Identifier: Apache-2.0
// A file in the user's cloud storage as a file handle (docs/spec/cloud-storage.md, 3).
import type { CloudContent, CloudFile } from '@gladoffice/cloud-storage'
import { handleRecords } from './handle-records'
import type { BrowserFileHandle, PlatformStorage, StoredHandle } from './storage-types'

/** The shell's side: the only place that signs in and sends. An editor frame has none. */
export interface CloudHost {
  /** the file as it is now; undefined when it holds `kept` */
  read(id: string, kept?: Uint8Array, signal?: AbortSignal): Promise<CloudContent | undefined>
  /** resolves once the service confirmed the bytes; `expected`: the only contents it may replace */
  write(file: CloudFile, bytes: Uint8Array, expected?: readonly Uint8Array[]): Promise<CloudFile>
}

interface CloudHandle extends BrowserFileHandle {
  readonly cloud: CloudFile
}

let host: CloudHost | undefined
export function setCloudHost(next: CloudHost | undefined): void {
  host = next
}
function hosted(): CloudHost {
  if (!host) throw new Error('No cloud storage here.')
  return host
}

export function cloudHandle(cloud: CloudFile): BrowserFileHandle {
  let file = cloud
  const take = ({ file: now, bytes, modified }: CloudContent) => {
    file = now
    return new File([bytes], now.name, { type: now.mimeType, lastModified: modified })
  }
  const handle: CloudHandle = {
    // a picked file's name comes with its content
    get name() {
      return file.name
    },
    get cloud() {
      return file
    },
    writeOnly: true,
    ...(cloud.id ? {} : { created: true as const }),
    getFile: async () => take((await hosted().read(file.id!))!),
    async newer(kept, signal) {
      const read = await hosted().read(file.id!, kept, signal)
      return read && take(read)
    },
    async isSameEntry(other) {
      const { id, provider } = (other as Partial<CloudHandle>).cloud ?? {}
      return !!id && id === file.id && provider === file.provider
    },
    // reading is never 'granted', so only what the user opens is read (platform.ts)
    queryPermission: async ({ mode }) => (mode === 'read' ? 'prompt' : 'granted'),
    requestPermission: async () => 'granted',
    async createWritable(options) {
      let pending = new Uint8Array()
      return {
        write: async (bytes) => void (pending = bytes),
        close: async () => void (file = await hosted().write(file, pending, options?.expected)),
      }
    },
  }
  return handle
}

/** The browser's storage, which keeps a cloud handle as its `CloudFile`. */
export const cloudRecords = (inner: PlatformStorage): PlatformStorage =>
  handleRecords(
    inner,
    ({ id, handle }) => ('cloud' in handle ? { id, cloud: handle.cloud } : { id, handle }),
    (value) => {
      const { id, cloud } = value as { id: string; cloud?: CloudFile }
      return cloud ? { id, handle: cloudHandle(cloud) } : (value as StoredHandle)
    },
  )
