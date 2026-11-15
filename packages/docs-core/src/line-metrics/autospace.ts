// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.

// ─── CJK detection ───────────────────────────────────────────────────────────

export function isCjk(cp: number): boolean {
  return (
    isHangul(cp) ||
    (cp >= 0x3000 && cp <= 0x30ff) ||
    (cp >= 0x3400 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xff00 && cp <= 0xffef)
  )
}

export function isHangul(cp: number): boolean {
  return (
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0x1100 && cp <= 0x11ff) ||
    (cp >= 0x3130 && cp <= 0x318f) ||
    (cp >= 0xa960 && cp <= 0xa97f) ||
    (cp >= 0xd7b0 && cp <= 0xd7ff)
  )
}

// ─── CJK-Latin autospace pads ────────────────────────────────────────────────
// Word's autoSpaceDE/DN gap measures ~1/4em while Chromium's text-autospace is
// fixed at 1/8em; the renderer wraps the character after each boundary in a
// .doc-autospace-pad span whose start margin supplies the other 1/8em. Pads
// only go between a directly adjacent CJK letter and a Latin letter/digit —
// never next to spaces or punctuation — matching where Chromium applies its
// native gap.

/** Han/kana/hangul letters; CJK punctuation and full/halfwidth forms get no gap */
function isCjkAutospaceSide(cp: number): boolean {
  if (cp >= 0x3000 && cp <= 0x303f) return false
  if (cp === 0x30fb) return false
  if (cp >= 0xff00 && cp <= 0xffef) return false
  return isCjk(cp)
}

function isLatinAlnum(cp: number): boolean {
  if ((cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a)) {
    return true
  }
  // Latin-1 Supplement / Extended letters, minus multiply/divide signs
  return cp >= 0xc0 && cp <= 0x24f && cp !== 0xd7 && cp !== 0xf7
}

export function needsAutospacePad(prevCp: number, nextCp: number): boolean {
  return (
    (isCjkAutospaceSide(prevCp) && isLatinAlnum(nextCp)) ||
    (isLatinAlnum(prevCp) && isCjkAutospaceSide(nextCp))
  )
}

function lastCodePoint(text: string): number {
  const tail = text.charCodeAt(text.length - 1)
  if (tail >= 0xdc00 && tail <= 0xdfff && text.length > 1) {
    return text.codePointAt(text.length - 2)!
  }
  return tail
}

/** pad between two adjacent stretches of text (last char of prev vs first of next) */
export function autospacePadBetween(prev: string, next: string): boolean {
  if (!prev || !next) return false
  return needsAutospacePad(lastCodePoint(prev), next.codePointAt(0)!)
}

/** UTF-16 length of the code point starting at offset */
export function codePointLengthAt(text: string, offset: number): number {
  return text.codePointAt(offset)! > 0xffff ? 2 : 1
}

/** UTF-16 offsets inside text where a pad belongs (between offset-1 and offset) */
export function autospaceBoundaries(text: string): number[] {
  const out: number[] = []
  let prev = -1
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i)!
    if (prev >= 0 && needsAutospacePad(prev, cp)) out.push(i)
    prev = cp
    i += cp > 0xffff ? 2 : 1
  }
  return out
}

// ─── Hangul-context spaces ───────────────────────────────────────────────────
// Word lays out a space touching a hangul character at 0.5em of the run size
// whatever the font's own space advance (corpus probe 2026-09-24: Batang
// 0.49-0.50, Malgun Gothic and a Times New Roman space inside a Korean run
// 0.51-0.52), while spaces between Latin letters, digits or punctuation keep
// the glyph's advance (0.25-0.36em). One hangul neighbour is enough (hangul
// then Latin or Latin then hangul are wide; hangul, comma, space, Latin is not).
// The renderer wraps each such space in a .doc-hangul-space span whose only
// glyph comes from the half-width space face.

/** UTF-16 offsets of the U+0020 in text with a hangul neighbour; prev/next
 *  are the texts adjacent to its ends (empty = no direct neighbour) */
export function hangulSpaceOffsets(text: string, prev = '', next = ''): number[] {
  const out: number[] = []
  let prevCp = prev ? lastCodePoint(prev) : -1
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i)!
    if (cp === 0x20) {
      const nextCp =
        i + 1 < text.length ? text.codePointAt(i + 1)! : next ? next.codePointAt(0)! : -1
      if (isHangul(prevCp) || isHangul(nextCp)) out.push(i)
    }
    prevCp = cp
    i += cp > 0xffff ? 2 : 1
  }
  return out
}

// ─── Justification symbols ──────────────────────────────────────────────────
// Chromium's Character::IsCJKIdeographOrSymbol (character_property_data.h)
// also covers these symbols outside the CJK blocks and counts them as
// justification opportunities like ideographs, so a justified line stretches
// after them; Word stretches only spaces around them (prod 012: the gap after
// U+2116 doubled). Emoji and the CJK blocks themselves are left to Chromium.
const CHROMIUM_CJK_SYMBOLS = new Set([
  0x2c7, 0x2ca, 0x2cb, 0x2d9, 0x2020, 0x2021, 0x2030, 0x203b, 0x203c, 0x2042, 0x2047, 0x2048,
  0x2049, 0x2051, 0x20dd, 0x20de, 0x2100, 0x2103, 0x2105, 0x2109, 0x210a, 0x2113, 0x2116, 0x2121,
  0x212b, 0x213b, 0x2150, 0x2151, 0x2152, 0x217f, 0x2189, 0x2307, 0x2312, 0x23ce, 0x2423, 0x25a0,
  0x25a1, 0x25a2, 0x25aa, 0x25ab, 0x25b1, 0x25b2, 0x25b3, 0x25b6, 0x25b7, 0x25bc, 0x25bd, 0x25c0,
  0x25c1, 0x25c6, 0x25c7, 0x25c9, 0x25cb, 0x25cc, 0x25ef, 0x2605, 0x2606, 0x260e, 0x2616, 0x2617,
  0x26a0, 0x2713, 0x271a, 0x273f, 0x2740, 0x2756, 0x2763, 0x2b1a,
])
const CHROMIUM_CJK_SYMBOL_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x2156, 0x215a],
  [0x2160, 0x216b],
  [0x2170, 0x217b],
  [0x23be, 0x23cc],
  [0x2460, 0x2492],
  [0x249c, 0x24ff],
  [0x25ce, 0x25d3],
  [0x25e2, 0x25e6],
  [0x2600, 0x2603],
  [0x2660, 0x266f],
  [0x2672, 0x267d],
  [0x2776, 0x277f],
]

export function isChromiumCjkSymbol(cp: number): boolean {
  if (cp < 0x2c7 || cp >= 0x2e80) return false
  if (CHROMIUM_CJK_SYMBOLS.has(cp)) return true
  return CHROMIUM_CJK_SYMBOL_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi)
}

/** UTF-16 ranges of the symbols Chromium would justify-expand after (all BMP) */
export function justifySymbolRanges(text: string): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = []
  for (let i = 0; i < text.length; i++) {
    if (isChromiumCjkSymbol(text.charCodeAt(i))) out.push({ from: i, to: i + 1 })
  }
  return out
}
