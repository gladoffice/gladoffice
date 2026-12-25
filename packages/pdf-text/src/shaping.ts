// SPDX-License-Identifier: Apache-2.0
// Projects that compile this source (each with its own bidi-js shim) get these types too.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- an ambient shim, not a module
/// <reference path="./bidi-js.d.ts" />
import type { Font, Glyph, GlyphRun } from '@pdf-lib/fontkit'
import bidiFactory from 'bidi-js'

const bidi = bidiFactory()
export type Direction = 'ltr' | 'rtl'

/** UTF-16 ranges in visual order, with logical text inside each directional run. */
export function bidiRuns(text: string, direction?: Direction, start = 0, end = text.length) {
  const embedding = bidi.getEmbeddingLevels(text, direction)
  const indices = Array.from({ length: end - start }, (_, i) => start + i)
  for (const [from, to] of bidi.getReorderSegments(text, embedding, start, end - 1)) {
    const reversed = indices.slice(from - start, to - start + 1).reverse()
    indices.splice(from - start, reversed.length, ...reversed)
  }
  const runs: { start: number; end: number; direction: Direction; level: number }[] = []
  for (const i of indices) {
    const level = embedding.levels[i]!
    const last = runs.at(-1)
    if (last && last.level === level && (i === last.end || i === last.start - 1)) {
      last.start = Math.min(last.start, i)
      last.end = Math.max(last.end, i + 1)
    } else runs.push({ start: i, end: i + 1, direction: level & 1 ? 'rtl' : 'ltr', level })
  }
  return runs
}

export interface ShapedGlyph {
  id: number
  text: string
  x: number
  y: number
  xAdvance: number
  xOffset: number
  yOffset: number
}

export interface ShapedText {
  glyphs: ShapedGlyph[]
  advance: number
  unitsPerEm: number
}

/**
 * Indic shaping draws a vowel before its consonant or a repha after its syllable, while
 * readers join glyph texts as drawn. The glyphs of such a stretch take its characters as
 * `text` spells them, one each and the rest the last: a glyph with a width and no text would
 * read as a space. So would the second half of Thai's sara am, which takes the first's text.
 */
function readingOrder(texts: string[], text: string, positions: GlyphRun['positions']): void {
  const sorted = (value: string) => [...value].sort().join('')
  let source = 0
  let start = 0
  let pending = ''
  for (const [i, own] of texts.entries()) {
    pending += own
    const last = i === texts.length - 1
    const spelled = text.slice(source, last ? text.length : source + pending.length)
    if (!last && sorted(pending) !== sorted(spelled)) continue
    const chars = [...spelled]
    for (; start < i; start++) texts[start] = chars.shift() ?? ''
    texts[i] = chars.join('')
    start = i + 1
    source += pending.length
    pending = ''
  }
  for (let i = 1; i < texts.length; i++)
    if (!texts[i] && positions[i]!.xAdvance && !positions[i - 1]!.xAdvance)
      [texts[i], texts[i - 1]] = [texts[i - 1]!, '']
}

/** Arabic vowels typed before the shadda that carries them, as Unicode's normal order has them. */
const BEFORE_SHADDA = /([\u064b-\u0650]+)\u0651/g
/** A Thai or Lao tone mark and the sara am after it. */
const TONE_AM = /([\u0e48-\u0e4b\u0ec8-\u0ecb]+[\u0e33\u0eb3])/

/**
 * fontkit's OpenType GSUB/GPOS engine, already loaded for font embedding. It stacks marks in
 * the order given; browsers (HarfBuzz) put the shadda under its vowel and the ring of sara am
 * under the tone first, so that order is made here.
 */
export function shapeText(font: Font, text: string, direction: Direction): ShapedText {
  const drawn = text.replace(BEFORE_SHADDA, '\u0651$1')
  const mirror = (value: string) =>
    [...value].map((c) => bidi.getMirroredCharacter(c) ?? c).join('')
  // The pinned fontkit types omit the supported script/language/direction arguments.
  const layout = font.layout.bind(font) as (
    text: string | Glyph[],
    features: Record<string, boolean>,
    script?: string,
    language?: string,
    direction?: Direction,
  ) => GlyphRun
  // fontkit keeps one glyph object per id, with the characters of its first use: letters
  // drawn with a shared outline (jeem and khah as hah plus a dot) would read back as the
  // first of them, in this word or an earlier one. During the layout each glyph it hands
  // out carries its own characters, on a view of the cached glyph.
  const cached = font as unknown as {
    getGlyph(id: number, codePoints?: number[]): Glyph | null
  }
  const features = { liga: false, clig: false, dlig: false, hlig: false }
  // by glyph, as a face cut to the text has no character for the ring alone
  const toneAm = (piece: string): Glyph[] => {
    const am = piece.at(-1)!
    const [ring, aa] = layout(am, features).glyphs
    if (!ring || !aa) return font.glyphsForString(piece)
    return [
      cached.getGlyph(ring.id, [])!,
      ...font.glyphsForString(piece.slice(0, -1)),
      cached.getGlyph(aa.id, [am.codePointAt(0)!])!,
    ]
  }
  const getGlyph = cached.getGlyph
  cached.getGlyph = function (id, codePoints = []) {
    const glyph = getGlyph.call(this, id, codePoints)
    return glyph && Object.create(glyph, { codePoints: { value: codePoints } })
  }
  let run: GlyphRun
  try {
    run = layout(
      direction === 'rtl'
        ? mirror(drawn)
        : TONE_AM.test(drawn)
          ? drawn
              .split(TONE_AM)
              .flatMap((part) => (TONE_AM.test(part) ? toneAm(part) : font.glyphsForString(part)))
          : drawn,
      features,
      undefined,
      undefined,
      direction,
    )
  } finally {
    delete (cached as { getGlyph?: unknown }).getGlyph
    if (cached.getGlyph !== getGlyph) cached.getGlyph = getGlyph
  }
  const texts = run.glyphs.map((glyph) => {
    const unicode = String.fromCodePoint(...glyph.codePoints)
    return direction === 'rtl' ? mirror(unicode) : unicode
  })
  // fontkit hides default-ignorable characters by replacing their glyph with a
  // zero-advance space. Restore the source character for ToUnicode, in logical order.
  const logical = run.glyphs.map((_, i) => i)
  if (direction === 'rtl') logical.reverse()
  let source = 0
  for (const i of logical) {
    if (texts[i] === ' ' && run.positions[i]!.xAdvance === 0) {
      const control = /^\p{Default_Ignorable_Code_Point}/u.exec(drawn.slice(source))?.[0]
      if (control) texts[i] = control
    }
    source += texts[i]!.length
  }
  if (direction === 'ltr') readingOrder(texts, text, run.positions)
  else if (drawn !== text) {
    texts.reverse()
    readingOrder(texts, text, [...run.positions].reverse())
    texts.reverse()
  }
  let x = 0
  let y = 0
  const glyphs = run.glyphs.map((glyph, i) => {
    const position = run.positions[i]!
    const shaped = {
      id: glyph.id,
      text: texts[i]!,
      x: x + position.xOffset,
      y: y + position.yOffset,
      xAdvance: position.xAdvance,
      xOffset: position.xOffset,
      yOffset: position.yOffset,
    }
    x += position.xAdvance
    y += position.yAdvance
    return shaped
  })
  return { glyphs, advance: x, unitsPerEm: font.unitsPerEm }
}

const hex = (value: number) => value.toString(16).padStart(4, '0')

/** A CMap uses at most 100 entries per section (PDF 1.7, 9.10.3). */
function cmap(name: string, type: number, entries: string[], operator: string): string {
  const sections: string[] = []
  for (let at = 0; at < entries.length; at += 100) {
    const chunk = entries.slice(at, at + 100)
    sections.push(`${chunk.length} begin${operator}\n${chunk.join('\n')}\nend${operator}`)
  }
  return `/CIDInit /ProcSet findresource begin
12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> def
/CMapName /${name} def /CMapType ${type} def
1 begincodespacerange <0000> <ffff> endcodespacerange
${sections.join('\n')}
endcmap CMapName currentdict /CMap defineresource pop end end`
}

/**
 * PDF character codes identify (glyph, Unicode) pairs, not just glyph IDs: Arabic
 * fonts can reuse one undotted outline for several letters.
 */
export class GlyphCodes {
  /** The first has code 1. */
  readonly entries: { id: number; text: string }[] = []
  private codes = new Map<string, string>()

  /** The code of glyph `id` drawn for `text`, as hexadecimal digits. */
  code(id: number, text: string): string {
    const key = `${id}:${text}`
    let code = this.codes.get(key)
    if (!code) this.codes.set(key, (code = hex(this.entries.push({ id, text }))))
    return code
  }

  encoding(): string {
    const entries = this.entries.map(({ id }, i) => `<${hex(i + 1)}> ${id}`)
    return cmap('GladOfficeGlyphs', 1, entries, 'cidchar')
  }

  toUnicode(): string {
    const unicode = (text: string) => text.split('').map((c) => hex(c.charCodeAt(0)))
    const entries = this.entries.map(({ text }, i) => `<${hex(i + 1)}> <${unicode(text).join('')}>`)
    return cmap('GladOfficeUnicode', 2, entries, 'bfchar')
  }
}
