// SPDX-License-Identifier: Apache-2.0
// Whether an Office package is protected with a password, apart from the rest of
// `./compound-file`: the shell and every editor frame ask it of each file they open.
import { at } from './zip-names'

/** a compound file's first 8 bytes */
export const CFB = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

/** whether a compound file names a stream `text` (names are UTF-16LE) */
export function hasStream(bytes: Uint8Array, text: string): boolean {
  const pattern = Array.from(text, (char) => [char.charCodeAt(0), 0]).flat()
  const first = pattern[0]!
  for (let index = bytes.indexOf(first); index >= 0; index = bytes.indexOf(first, index + 1))
    if (at(bytes, index, pattern)) return true
  return false
}

/** An OLE compound file by its first 8 bytes: what an encrypted package is, never a ZIP. */
export const isCompoundFile = (bytes: Uint8Array): boolean => at(bytes, 0, CFB)

/** The stream a password-encrypted Office package (MS-OFFCRYPTO) keeps its bytes in. */
export const ENCRYPTED_PACKAGE = 'EncryptedPackage'

/** A compound file with an EncryptedPackage stream: a password-encrypted Office package. */
export const isEncryptedPackage = (bytes: Uint8Array): boolean =>
  isCompoundFile(bytes) && hasStream(bytes, ENCRYPTED_PACKAGE)

/** The names of Office packages: what can keep a password */
export const isPackageName = (name: string): boolean =>
  /\.(?:(?:do[ct]|xl[st]|pp[ts]|pot)[xm]|xlsb)$/i.test(name)

/** By its name too: a message or an old file that only holds an encrypted one has its stream. */
export const isProtectedPackage = (file: { name: string; bytes: Uint8Array }): boolean =>
  isPackageName(file.name) && isEncryptedPackage(file.bytes)
