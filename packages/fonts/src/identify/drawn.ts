// SPDX-License-Identifier: Apache-2.0
// A hosted face as outlines: the bytes PDF writers embed, read with fontkit (docs/spec/fonts.md,
// Identify a font).
import { loadFontkit } from '@gladoffice/pdf-text/faces'
import { sfntBytes } from '../sfnt-bytes'
import { mergeSlices } from '../embed/merge'
import { SHAPED, scriptRuns, shapedFirst, shapingText } from '../shaping'
import { outlineOf, type Outline } from './raster'
import type { Face } from './shapes'

interface Font {
  unitsPerEm: number
  ascent: number
  descent: number
  layout(text: string): {
    glyphs: { path: { commands: { command: string; args: number[] }[] } }[]
    positions: { xAdvance: number; xOffset: number; yOffset: number }[]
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

/** `face` cut to `text`, or null when the family lacks a character of it; throws when it cannot be had */
export async function drawnFont(
  { family, weight, italic }: Face,
  text: string,
  signal?: AbortSignal,
): Promise<DrawnFont | null> {
  // only where they are needed: a Japanese or Korean text's parts would load slices of their own
  const wanted = SHAPED.some((re) => re.test(text)) ? shapingText(text) : text
  const got = await sfntBytes(family, weight, wanted, { italic })
  signal?.throwIfAborted()
  if (!got.ok) throw new Error(`${family}: ${got.reason}`)
  const has = got.faces.map((f) => f.text).join('')
  if ([...text].some((c) => c.trim() && !has.includes(c))) return null
  const fontkit = (await loadFontkit()) as unknown as { create(bytes: Uint8Array): Font }
  const font = fontkit.create(mergeSlices(shapedFirst(got.faces).map((f) => f.bytes)))
  /** the glyphs with their places: fontkit shapes a text by the rules of its first script alone */
  const laid = (value: string) => {
    let x = 0
    const glyphs = scriptRuns(value).flatMap((run) => {
      const { glyphs, positions } = font.layout(run)
      return glyphs.map((g, i) => {
        const { xAdvance, xOffset, yOffset } = positions[i]!
        const at = [x + xOffset, yOffset] as const
        x += xAdvance
        return { commands: g.path.commands, at }
      })
    })
    return { glyphs, advance: x }
  }
  return {
    unitsPerEm: font.unitsPerEm,
    ascent: font.ascent / font.unitsPerEm,
    descent: -font.descent / font.unitsPerEm,
    outline: (value) => laid(value).glyphs.flatMap((g) => outlineOf(g.commands, ...g.at)),
    advance: (value) => laid(value).advance,
  }
}
