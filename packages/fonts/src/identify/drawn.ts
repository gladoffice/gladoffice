// SPDX-License-Identifier: Apache-2.0
// A hosted face as outlines: the bytes PDF writers embed, read with fontkit (docs/spec/fonts.md,
// Identify a font).
import { loadFontkit } from '@gladoffice/pdf-text/faces'
import { sfntBytes } from '../sfnt-bytes'
import { mergeSlices } from '../embed/merge'
import { outlineOf, type Outline } from './raster'
import type { Face } from './shapes'

interface Font {
  unitsPerEm: number
  ascent: number
  descent: number
  layout(text: string): {
    glyphs: { path: { commands: { command: string; args: number[] }[] } }[]
    positions: { xAdvance: number; xOffset: number }[]
  }
}

export interface DrawnFont {
  unitsPerEm: number
  /** em, both above 0 */
  ascent: number
  descent: number
  outline(text: string): Outline
  /** how far a text's end is from its start, in font units */
  advance(text: string): number
}

/** `face` cut to `text`, or null when the family lacks a character of it or cannot be read */
export async function drawnFont(
  { family, weight, italic }: Face,
  text: string,
  signal?: AbortSignal,
): Promise<DrawnFont | null> {
  const got = await sfntBytes(family, weight, text, { italic })
  signal?.throwIfAborted()
  if (!got.ok || !got.faces.length) return null
  const has = got.faces.map((f) => f.text).join('')
  if ([...text].some((c) => c.trim() && !has.includes(c))) return null
  const fontkit = (await loadFontkit()) as unknown as { create(bytes: Uint8Array): Font }
  let font: Font
  try {
    font = fontkit.create(mergeSlices(got.faces.map((f) => f.bytes)))
  } catch {
    // one font that cannot be read leaves the others to compare
    return null
  }
  return {
    unitsPerEm: font.unitsPerEm,
    ascent: font.ascent / font.unitsPerEm,
    descent: -font.descent / font.unitsPerEm,
    outline(value) {
      const { glyphs, positions } = font.layout(value)
      let x = 0
      return glyphs.flatMap((g, i) => {
        const { xAdvance, xOffset } = positions[i]!
        const at = x + xOffset
        x += xAdvance
        return outlineOf(g.path.commands, at)
      })
    },
    advance: (value) => font.layout(value).positions.reduce((sum, p) => sum + p.xAdvance, 0),
  }
}
