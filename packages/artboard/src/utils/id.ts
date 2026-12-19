// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

export const ID_LENGTH = 10

/** URL-safe random id, default 10 chars (~59 bits) */
export function uid(length = ID_LENGTH): string {
  let id = ''
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  for (let i = 0; i < length; i++) id += ALPHABET[bytes[i] % ALPHABET.length]
  return id
}
