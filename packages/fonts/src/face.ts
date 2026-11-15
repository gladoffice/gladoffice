// SPDX-License-Identifier: Apache-2.0
/**
 * A font face made from a file's own bytes (docs/spec/fonts.md, Faces from bytes): the fonts
 * a Word document embeds and the faces PDFium hands back for a PDF's text. The caller adds it
 * to `document.fonts` when it still wants it. No imports: it rides the FileMenu chunk the
 * editors open with (apps/web/config/shared-helpers.ts, editorHelpers).
 */

/**
 * The face once loaded, or null when the browser cannot read the bytes. Null at once, with
 * no promise, when no face can be made: an invalid descriptor, or no FontFace (Node). The
 * bytes must not live in a shared buffer.
 */
export function loadFontFace(
  family: string,
  bytes: Uint8Array<ArrayBuffer>,
  descriptors?: FontFaceDescriptors,
): Promise<FontFace | null> | null {
  if (typeof FontFace === 'undefined') return null
  let face: FontFace
  try {
    face = new FontFace(family, bytes, descriptors)
  } catch {
    return null
  }
  return face.load().then(
    () => face,
    () => null,
  )
}
