// SPDX-License-Identifier: Apache-2.0
// What a cloud storage does for GladOffice (docs/spec/cloud-storage.md, 3 and 4).

/** What is kept of a file in the cloud, with the handles of the files on disk: never a token. */
export interface CloudFile {
  provider: 'google-drive'
  /** none: a file not made yet, in `folder` (none: the storage's top) */
  id?: string
  folder?: string
  name: string
  mimeType: string
}

export interface CloudContent {
  file: CloudFile
  bytes: Uint8Array<ArrayBuffer>
  modified: number
}

export interface CloudProvider {
  /** The file as the storage has it; undefined when its content has the digest `kept`. */
  read(id: string, kept?: string): Promise<CloudContent | undefined>
  /**
   * Resolves only once the service has confirmed a revision with these bytes. `expected`: the
   * digests of the contents it may replace, any when absent; a file with another content rejects
   * with `changed` and stays as it is.
   */
  write(
    file: CloudFile,
    bytes: Uint8Array<ArrayBuffer>,
    expected?: readonly string[],
  ): Promise<CloudFile>
}

export type CloudReason =
  | 'offline'
  | 'signed-out'
  | 'changed'
  | 'gone'
  | 'denied'
  | 'busy'
  | 'full'
  | 'google-format'
  | 'too-large'
  | 'unconfirmed'
  | 'failed'

export class CloudError extends Error {
  readonly reason: CloudReason
  constructor(reason: CloudReason) {
    super(`Cloud storage: ${reason}`)
    this.name = 'CloudError'
    this.reason = reason
  }
}
