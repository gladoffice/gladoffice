// SPDX-License-Identifier: Apache-2.0
// What a cloud storage does for GladOffice (docs/spec/cloud-storage.md, 3 and 4).

import type { CloudContent, CloudFile } from '@gladoffice/platform/cloud-file'

export type { CloudContent, CloudFile }

export interface CloudProvider {
  /** The file as the storage has it; undefined when its content has the digest `kept`. */
  read(id: string, kept?: string): Promise<CloudContent | undefined>
  /** An id for a new file, which every try to make it then has: it is never made twice. */
  newId(): Promise<string>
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
