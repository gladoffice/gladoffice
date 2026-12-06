// SPDX-License-Identifier: Apache-2.0
// Whether bytes are a password-encrypted Office package (MS-OFFCRYPTO), without the crypto
// code: the CLI sniffs inputs with it (docs/spec/docs-encrypted-files.md).

const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
export const ENCRYPTED_PACKAGE = 'EncryptedPackage'

/** An OLE compound file by its first 8 bytes: what an encrypted package is, never a ZIP. */
export const isCompoundFile = (bytes: Uint8Array) =>
  bytes.length >= 8 && CFB_MAGIC.every((value, index) => bytes[index] === value)

/** A compound file with an EncryptedPackage stream: an encrypted Office package. */
export function isEncryptedPackage(bytes: Uint8Array): boolean {
  if (!isCompoundFile(bytes)) return false
  const name = [...ENCRYPTED_PACKAGE].flatMap((char) => [char.charCodeAt(0), 0])
  outer: for (let i = 0; i <= bytes.length - name.length; i++) {
    for (let j = 0; j < name.length; j++) if (bytes[i + j] !== name[j]) continue outer
    return true
  }
  return false
}
