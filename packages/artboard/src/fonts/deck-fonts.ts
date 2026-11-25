// SPDX-License-Identifier: Apache-2.0
/**
 * Fonts a deck carries (docs/spec/pptx-embedded-fonts.md, Drawing with them): the faces
 * `importPptx` decodes, registered from their bytes with the browser's FontFace API.
 * Nothing is fetched or installed; each document runs in its own frame, so its faces end
 * with it. An embedded family wins over the app's own faces (loader.ts, pdf-faces.ts). A
 * `.glad` file's faces (`fonts.files`) take the same path, and every face is kept as the
 * document's stored faces (docs/spec/font-embedding.md, 4 and 5), written back on save.
 */
import type { FaceStyle, StoredFace } from '@gladoffice/platform/font-embed'
import { fromBase64 } from '@gladoffice/platform/base64'
import type { DocFonts } from '../types-fonts'

/** A decoded face: a single-face sfnt and the deck's name and style for it. */
interface DeckFont {
  family: string
  bold: boolean
  italic: boolean
  bytes: Uint8Array
}

const families = new Set<string>()
/** the faces the opened file embeds, the browser's refusals included */
const stored: StoredFace[] = []

const styleOf = (bold: boolean, italic: boolean): FaceStyle =>
  bold ? (italic ? 'boldItalic' : 'bold') : italic ? 'italic' : 'regular'

/** The faces the opened file embeds (a deck's or a `.glad` file's), as they were stored. */
export const storedFaces = (): readonly StoredFace[] => stored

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
  for (const font of fonts)
    stored.push({ family: font.family, style: styleOf(font.bold, font.italic), bytes: font.bytes })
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

/**
 * A `.glad` file's own faces (`fonts.files`), registered before anything draws, and taken out
 * of the document: the editor keeps them as the stored faces, and a save writes the faces its
 * setting chooses (fonts/embedding.ts).
 */
export async function adoptFileFonts(
  doc: { fonts?: DocFonts },
  fontSet?: { add(face: FontFace): unknown },
  Face?: typeof FontFace,
): Promise<string[]> {
  const files = doc.fonts?.files
  if (!files) return []
  delete doc.fonts!.files
  return registerDeckFonts(
    files.map((file) => ({
      family: file.family,
      bold: file.style === 'bold' || file.style === 'boldItalic',
      italic: file.style === 'italic' || file.style === 'boldItalic',
      bytes: fromBase64(file.src.slice(file.src.indexOf(',') + 1)),
    })),
    fontSet,
    Face,
  )
}

/** Forget the registered families (tests). */
export function resetDeckFonts(): void {
  families.clear()
  stored.length = 0
}
