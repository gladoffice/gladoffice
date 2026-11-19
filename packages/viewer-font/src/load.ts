// SPDX-License-Identifier: Apache-2.0
/**
 * A font file as an sfnt: TrueType and OpenType as they are, WOFF and WOFF2 unwrapped, a
 * collection as its first face (with every face alongside).
 */
import { collectionFaces, formatOf, type FontFormat } from './sfnt'

interface FontFile {
  format: FontFormat
  /** the TrueType or OpenType bytes: a collection's first face */
  sfnt: Uint8Array
  /** a collection's faces, each a font of its own (the first is `sfnt`) */
  faces?: Uint8Array[]
}

export async function fontFile(bytes: Uint8Array): Promise<FontFile> {
  const format = formatOf(bytes)
  if (format === 'collection') {
    const faces = collectionFaces(bytes)
    return { format, sfnt: faces[0]!, faces }
  }
  if (format === 'woff') return { format, sfnt: await (await import('./woff')).woffToSfnt(bytes) }
  if (format === 'woff2') {
    // the repository's own WOFF2 decoder, loaded with the first WOFF2
    const { woff2ToSfnt } = await import('@gladoffice/fonts/woff2')
    return { format, sfnt: await woff2ToSfnt(bytes) }
  }
  return { format, sfnt: bytes }
}
