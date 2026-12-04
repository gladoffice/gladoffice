// SPDX-License-Identifier: Apache-2.0
/**
 * FBZ (docs/spec/viewers.md, E-book): a zip holding one FB2 book. The viewer opens the FB2
 * inside, so its reader, converters, protection check and remembered state are the FB2's.
 * DOM-free.
 */
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import type { OfficeFile } from '@gladoffice/platform'

/** the FB2 inside may unpack to at most this many bytes (zip-bomb guard) */
export const FBZ_LIMIT = 256 * 1024 ** 2

/** the bytes of the FB2 book in an FBZ's bytes; throws when it holds none */
export function unpackFbz(bytes: Uint8Array): Uint8Array {
  let inner: string | undefined
  const files = unzipCapped(bytes, undefined, (name, originalSize) => {
    if (inner || !/\.fb2$/i.test(name) || originalSize > FBZ_LIMIT) return false
    inner = name
    return true
  })
  const fb2 = inner && files[inner]
  if (!fb2) throw new Error('The FBZ holds no FB2 book')
  return fb2
}

/** the FB2 book an FBZ holds (named after the FBZ), any other file as it is */
export function innerBook(file: OfficeFile): OfficeFile {
  if (!/\.fbz$/i.test(file.name)) return file
  return {
    ...file,
    name: file.name.replace(/\.fbz$/i, '.fb2'),
    bytes: unpackFbz(file.bytes),
    mimeType: 'application/x-fictionbook+xml',
  }
}
