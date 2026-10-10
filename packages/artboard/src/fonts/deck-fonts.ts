// SPDX-License-Identifier: Apache-2.0
/**
 * Fonts a deck carries (docs/spec/pptx-embedded-fonts.md, Drawing with them): the faces
 * `importPptx` decodes, registered from their bytes with the browser's FontFace API.
 * Nothing is fetched or installed; each document runs in its own frame, so its faces end
 * with it. An embedded family wins over the app's own faces (loader.ts, pdf-faces.ts).
 */

/** A decoded face: a single-face sfnt and the deck's name and style for it. */
export interface DeckFont {
  family: string
  bold: boolean
  italic: boolean
  bytes: Uint8Array
}

const families = new Set<string>()

/** Whether the open deck brought this family with it. */
export const isDeckFont = (family: string): boolean => families.has(family)

/**
 * Registers each face whose bytes the browser accepts; returns the families now drawn
 * in the deck's own faces.
 */
export async function registerDeckFonts(
  fonts: DeckFont[],
  fontSet: { add(face: FontFace): unknown } = document.fonts,
  Face: typeof FontFace = FontFace,
): Promise<string[]> {
  const loaded = await Promise.all(
    fonts.map(async (font) => {
      const face = new Face(font.family, font.bytes.slice().buffer, {
        weight: font.bold ? '700' : '400',
        style: font.italic ? 'italic' : 'normal',
      })
      try {
        await face.load()
      } catch {
        // the browser's font sanitizer refused it: the text draws as if it were missing
        return null
      }
      fontSet.add(face)
      families.add(font.family)
      return font.family
    }),
  )
  return [...new Set(loaded.filter((f): f is string => f !== null))]
}

/** Forget the registered families (tests). */
export function resetDeckFonts(): void {
  families.clear()
}
