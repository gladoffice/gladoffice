// SPDX-License-Identifier: Apache-2.0
// node.ts in a browser: the hash works, a file path cannot be opened.
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

export const createHash = (_algorithm: 'sha256') => ({
  update: (input: Uint8Array | string) => ({
    digest: (_encoding: 'hex') =>
      bytesToHex(sha256(typeof input === 'string' ? new TextEncoder().encode(input) : input)),
  }),
})

export const randomUUID = () => crypto.randomUUID()

const noFiles = (): never => {
  throw new Error('A browser has no file paths.')
}
export {
  noFiles as basename,
  noFiles as closeSync,
  noFiles as dirname,
  noFiles as fsyncSync,
  noFiles as join,
  noFiles as openSync,
  noFiles as readFileSync,
  noFiles as rename,
  noFiles as rm,
  noFiles as writeFileSync,
}
