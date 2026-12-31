// SPDX-License-Identifier: Apache-2.0
// The visitor's own Arial, Times New Roman or Courier New scaled to a hosted family's widths and
// line, drawn until the family arrives, so a style page does not move when it does
// (docs/spec/styles-site.md, Each style page wears its own style).
import opentype from 'opentype.js'
import { decompress } from 'woff2-encoder'

/** a style page's kind of words, the letters by how often they come */
const WORDS =
  'keywords geometric ornament, streamlined letters, printed poster of the period. tags nostalgic, ' +
  'artificial. a decorative style with strong lines and rich colours for events, hotels and music'
/** scaled on their own: display faces draw them far wider or narrower beside their small letters */
const CAPITALS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** a device font under its names on Windows and macOS, on Linux and on ChromeOS, with its average
    advance in em, regular and bold, over WORDS and over CAPITALS */
interface DeviceFont {
  names: string[]
  words: [number, number]
  capitals: [number, number]
}
const ARIAL: DeviceFont = {
  names: ['Arial', 'Liberation Sans', 'Arimo'],
  words: [0.4268, 0.4644],
  capitals: [0.6774, 0.688],
}
const DEVICE: Record<string, DeviceFont> = {
  serif: {
    names: ['Times New Roman', 'Liberation Serif', 'Tinos'],
    words: [0.3885, 0.4137],
    capitals: [0.6667, 0.7052],
  },
  mono: {
    names: ['Courier New', 'Liberation Mono', 'Cousine'],
    words: [0.6001, 0.6001],
    capitals: [0.6001, 0.6001],
  },
}

/** letters of the scripts the device fonts draw: Latin, Extended, Vietnamese, Cyrillic */
const DRAWN = [0x61, 0x101, 0x1ea1, 0x430]

const covers = (ranges: string, code: number) =>
  ranges.split(',').some((range) => {
    const [from, to = from] = range.trim().slice(2).split('-')
    return code >= parseInt(from!, 16) && code <= parseInt(to!, 16)
  })

interface Slice {
  weight: [number, number]
  /** its `unicode-range` */
  ranges: string
  read: () => Uint8Array
}

/** opentype.js 2's variable fonts, which its published types do not have */
type VariableFont = opentype.Font & {
  variation: { getTransform(glyph: opentype.Glyph, axes: { wght: number }): opentype.Glyph }
}

const percent = (n: number) => `${(n * 100).toFixed(2)}%`

/** `@font-face` rules of `name` at each of `weights`, from the family's upright slices. */
export async function scaledFallback(
  name: string,
  category: string,
  slices: Slice[],
  weights: number[],
): Promise<string> {
  const device = DEVICE[category] ?? ARIAL
  const rules: string[] = []
  for (const weight of weights) {
    const drawn = slices.filter(
      (s) =>
        weight >= s.weight[0] && weight <= s.weight[1] && DRAWN.some((c) => covers(s.ranges, c)),
    )
    const latin = drawn.find((s) => covers(s.ranges, 0x61))
    if (!latin) continue
    const font = opentype.parse(
      // copied, as the decoder takes a Buffer for no bytes under jsdom (languages.test.ts)
      Uint8Array.from(await decompress(Uint8Array.from(latin.read()))).buffer,
    ) as VariableFont
    const advance = (text: string) => {
      let sum = 0
      for (const char of text) {
        const glyph = font.charToGlyph(char)
        const drawnGlyph = font.tables.fvar
          ? font.variation.getTransform(glyph, { wght: weight })
          : glyph
        sum += drawnGlyph.advanceWidth ?? 0
      }
      return sum / font.unitsPerEm / text.length
    }
    const { ascender, descender, lineGap } = font.tables.hhea as Record<string, number>
    const bold = weight >= 600 ? 1 : 0
    const src = device.names.map((n) => `local("${n}${bold ? ' Bold' : ''}")`).join(',')
    const rule = (scale: number, ranges: string) => {
      const line = (n: number) => percent(n / font.unitsPerEm / scale)
      return (
        `@font-face{font-family:${JSON.stringify(name)};font-weight:${weight};src:${src};` +
        `size-adjust:${percent(scale)};ascent-override:${line(ascender!)};` +
        `descent-override:${line(-descender!)};line-gap-override:${line(lineGap!)};` +
        `unicode-range:${ranges};}`
      )
    }
    // where ranges overlap the later rule wins
    rules.push(
      rule(advance(WORDS) / device.words[bold]!, drawn.map((s) => s.ranges).join(', ')),
      rule(advance(CAPITALS) / device.capitals[bold]!, 'U+0041-005A'),
    )
  }
  return rules.join('\n')
}
