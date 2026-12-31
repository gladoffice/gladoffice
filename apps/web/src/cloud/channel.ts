// SPDX-License-Identifier: Apache-2.0
// How a window that was at Google hands its answer to the shell (docs/spec/cloud-storage.md, 3).

/** what the user does in the window */
export type CloudWish = 'sign-in' | 'open' | 'folder'

/** The nonce, which only the shell and its window know, is in the name: no other page listens. */
export const cloudChannel = (nonce: string): string => `gladoffice-cloud-${nonce}`

/** what `cloud-return.html` gets in its address and passes on, each a string */
export interface CloudAnswer {
  nonce: string
  token?: string
  /** seconds */
  expires?: string
  /** the picked files or the folder, with spaces between */
  ids?: string
  /** `cancelled`, or what Google said */
  error?: string
}
