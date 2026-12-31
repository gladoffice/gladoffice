// SPDX-License-Identifier: Apache-2.0
// A file in the user's cloud storage (docs/spec/cloud-storage.md, 3): types only, here because
// this package is published and @gladoffice/cloud-storage is not.

/** What is kept of a file in the cloud, with the handles of the files on disk: never a token. */
export interface CloudFile {
  provider: 'google-drive'
  id: string
  /** not made yet: it will be, under this id, in `folder` (none: the storage's top) */
  fresh?: true
  folder?: string
  name: string
  mimeType: string
}

export interface CloudContent {
  file: CloudFile
  bytes: Uint8Array<ArrayBuffer>
  modified: number
}
