// SPDX-License-Identifier: Apache-2.0
/**
 * Unicode's Mathematical Alphanumeric Symbols: what an OMML run's script and style
 * (m:scr, m:sty) look like as characters. MathML Core has no mathvariant beyond
 * "normal", so a bold or double-struck letter is drawn as its own character; and a
 * Word file that typed the character itself (ℝ) reads back as \mathbb{R}.
 */
import type { MathFont, MathScript, MathStyle } from './symbols'

type Variant =
  | 'bold'
  | 'italic'
  | 'bold-italic'
  | 'script'
  | 'bold-script'
  | 'fraktur'
  | 'bold-fraktur'
  | 'double-struck'
  | 'sans-serif'
  | 'sans-serif-bold'
  | 'sans-serif-italic'
  | 'sans-serif-bold-italic'
  | 'monospace'

/** first code point of A–Z (a–z follow 26 later) per variant */
const LATIN: Record<Variant, number> = {
  bold: 0x1d400,
  italic: 0x1d434,
  'bold-italic': 0x1d468,
  script: 0x1d49c,
  'bold-script': 0x1d4d0,
  fraktur: 0x1d504,
  'double-struck': 0x1d538,
  'bold-fraktur': 0x1d56c,
  'sans-serif': 0x1d5a0,
  'sans-serif-bold': 0x1d5d4,
  'sans-serif-italic': 0x1d608,
  'sans-serif-bold-italic': 0x1d63c,
  monospace: 0x1d670,
}

/** letters Unicode had already encoded elsewhere (the holes of the block) */
const HOLES: Partial<Record<Variant, Record<string, string>>> = {
  italic: { h: 'ℎ' },
  script: {
    B: 'ℬ',
    E: 'ℰ',
    F: 'ℱ',
    H: 'ℋ',
    I: 'ℐ',
    L: 'ℒ',
    M: 'ℳ',
    R: 'ℛ',
    e: 'ℯ',
    g: 'ℊ',
    o: 'ℴ',
  },
  fraktur: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' },
  'double-struck': { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' },
}

/** first code point of Α (α follows 26 later) per variant that has Greek */
const GREEK: Partial<Record<Variant, number>> = {
  bold: 0x1d6a8,
  italic: 0x1d6e2,
  'bold-italic': 0x1d71c,
  'sans-serif-bold': 0x1d756,
  'sans-serif-bold-italic': 0x1d790,
}

/** the Greek symbols after ω in each Greek block, in order */
const GREEK_TAIL = ['∂', 'ϵ', 'ϑ', 'ϰ', 'ϕ', 'ϱ', 'ϖ']

const DIGITS: Partial<Record<Variant, number>> = {
  bold: 0x1d7ce,
  'double-struck': 0x1d7d8,
  'sans-serif': 0x1d7e2,
  'sans-serif-bold': 0x1d7ec,
  monospace: 0x1d7f6,
}

function variantOf(scr: MathScript | undefined, sty: MathStyle | undefined): Variant | null {
  const bold = sty === 'b' || sty === 'bi'
  switch (scr) {
    case 'script':
      return bold ? 'bold-script' : 'script'
    case 'fraktur':
      return bold ? 'bold-fraktur' : 'fraktur'
    case 'double-struck':
      return 'double-struck'
    case 'monospace':
      return 'monospace'
    case 'sans-serif':
      return sty === 'b'
        ? 'sans-serif-bold'
        : sty === 'bi'
          ? 'sans-serif-bold-italic'
          : sty === 'i'
            ? 'sans-serif-italic'
            : 'sans-serif'
    default:
      return sty === 'b' ? 'bold' : sty === 'bi' ? 'bold-italic' : null
  }
}

function styledChar(ch: string, variant: Variant): string {
  const code = ch.codePointAt(0) ?? 0
  const hole = HOLES[variant]?.[ch]
  if (hole) return hole
  if (code >= 0x41 && code <= 0x5a) return String.fromCodePoint(LATIN[variant] + code - 0x41)
  if (code >= 0x61 && code <= 0x7a) return String.fromCodePoint(LATIN[variant] + 26 + code - 0x61)
  if (code >= 0x30 && code <= 0x39) {
    const base = DIGITS[variant]
    return base === undefined ? ch : String.fromCodePoint(base + code - 0x30)
  }
  const greek = GREEK[variant]
  if (greek !== undefined) {
    if (code >= 0x391 && code <= 0x3a9) return String.fromCodePoint(greek + code - 0x391)
    if (ch === 'ϴ') return String.fromCodePoint(greek + 0x11)
    if (ch === '∇') return String.fromCodePoint(greek + 25)
    if (code >= 0x3b1 && code <= 0x3c9) return String.fromCodePoint(greek + 26 + code - 0x3b1)
    const tail = GREEK_TAIL.indexOf(ch)
    if (tail >= 0) return String.fromCodePoint(greek + 51 + tail)
  }
  return ch
}

/** `text` as the characters of its OMML font; unchanged for plain, italic and upright */
export function styleText(text: string, font: MathFont): string {
  const variant = variantOf(font.scr, font.sty)
  if (!variant) return text
  let out = ''
  for (const ch of text) out += styledChar(ch, variant)
  return out
}

const VARIANT_FONTS: Record<Variant, MathFont> = {
  bold: { sty: 'b' },
  italic: { sty: 'i' },
  'bold-italic': { sty: 'bi' },
  script: { scr: 'script', sty: 'p' },
  'bold-script': { scr: 'script', sty: 'b' },
  fraktur: { scr: 'fraktur', sty: 'p' },
  'bold-fraktur': { scr: 'fraktur', sty: 'b' },
  'double-struck': { scr: 'double-struck', sty: 'p' },
  'sans-serif': { scr: 'sans-serif', sty: 'p' },
  'sans-serif-bold': { scr: 'sans-serif', sty: 'b' },
  'sans-serif-italic': { scr: 'sans-serif', sty: 'i' },
  'sans-serif-bold-italic': { scr: 'sans-serif', sty: 'bi' },
  monospace: { scr: 'monospace', sty: 'p' },
}

let plainOf: Map<string, { ch: string; font: MathFont }> | null = null

/** a math alphanumeric character as its plain letter and font; null for any other */
export function unstyleChar(ch: string): { ch: string; font: MathFont } | null {
  if (!plainOf) {
    plainOf = new Map()
    const bases = [
      ...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
      ...'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρςστυφχψω',
      ...GREEK_TAIL,
      'ϴ',
      '∇',
    ]
    for (const variant of Object.keys(VARIANT_FONTS) as Variant[]) {
      // italic letters are what plain math letters already are
      if (variant === 'italic') continue
      for (const base of bases) {
        const styled = styledChar(base, variant)
        if (styled !== base && !plainOf.has(styled))
          plainOf.set(styled, { ch: base, font: VARIANT_FONTS[variant] })
      }
    }
    for (const base of bases) {
      const styled = styledChar(base, 'italic')
      if (styled !== base && !plainOf.has(styled)) plainOf.set(styled, { ch: base, font: {} })
    }
  }
  return plainOf.get(ch) ?? null
}
