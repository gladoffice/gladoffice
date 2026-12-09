// SPDX-License-Identifier: Apache-2.0
/**
 * The `w:charset`, `w:panose1`, `w:family` and `w:pitch` of an embedded font's font table
 * entry (docs/spec/font-embedding.md, section 5). Word draws East Asian text with an
 * embedded face only when the entry names an East Asian charset that the face's OS/2 code
 * page bits declare.
 */
import { codePageRange1, table } from '@gladoffice/fonts/sfnt'

/** Charsets as w:charset writes them: the Windows charset byte in hex. Never 82 (Johab). */
export type Charset = '00' | '80' | '81' | '86' | '88'

/** each charset's ulCodePageRange1 bit */
const CODE_PAGE_BIT: Record<Charset, number> = {
  '00': 0,
  '80': 17,
  '81': 19,
  '86': 18,
  '88': 20,
}
const EAST_ASIAN: readonly Charset[] = ['86', '88', '80', '81']

/** the code page bits every face declares (0 for a face without them) */
export function declaredCodePages(faces: readonly Uint8Array[]): number {
  let bits = -1
  for (const bytes of faces) {
    let own = 0
    try {
      own = codePageRange1(bytes) ?? 0
    } catch {
      // a face too damaged to read declares nothing
    }
    bits &= own
  }
  return faces.length ? bits >>> 0 : 0
}

/**
 * The charset to write for a family wanting `want` ('00' for Latin-only text, undefined for
 * no text) whose faces all declare `declared`, and the code page bit to set in every face
 * when they do not declare it (section 5).
 */
export function chooseCharset(
  want: Charset | undefined,
  declared: number,
): { charset: Charset; bit?: number } {
  const has = (charset: Charset) => ((declared >>> CODE_PAGE_BIT[charset]) & 1) === 1
  if (want === '00') return has('00') ? { charset: '00' } : { charset: '00', bit: 0 }
  const order = want ? [want, ...EAST_ASIAN.filter((c) => c !== want)] : EAST_ASIAN
  const found = order.find(has)
  if (found) return { charset: found }
  return want ? { charset: want, bit: CODE_PAGE_BIT[want] } : { charset: '00' }
}

/** the charset of a `w:lang w:eastAsia` value, or undefined for a language without one */
export function charsetOfLang(lang: string | undefined): Charset | undefined {
  if (!lang) return undefined
  if (/^zh[-_](?:TW|HK|MO|Hant)\b/i.test(lang)) return '88'
  if (/^zh\b/i.test(lang)) return '86'
  if (/^ja\b/i.test(lang)) return '80'
  if (/^ko\b/i.test(lang)) return '81'
  return undefined
}

/** the charset a character alone gives away: kana Japanese, Hangul Korean (halfwidth too) */
export function charsetOfChar(cp: number): Charset | undefined {
  if (
    (cp >= 0x3040 && cp <= 0x30ff) ||
    (cp >= 0x31f0 && cp <= 0x31ff) ||
    (cp >= 0xff66 && cp <= 0xff9f)
  )
    return '80'
  if (
    (cp >= 0x1100 && cp <= 0x11ff) ||
    (cp >= 0x3130 && cp <= 0x318f) ||
    (cp >= 0xa960 && cp <= 0xa97f) ||
    (cp >= 0xac00 && cp <= 0xd7ff) ||
    (cp >= 0xffa0 && cp <= 0xffdc)
  )
    return '81'
  return undefined
}

const os2Of = (bytes: Uint8Array) => {
  try {
    const at = table(bytes, 0, 'OS/2')
    return at && at.at + at.length <= bytes.length
      ? { at: at.at, length: at.length, v: new DataView(bytes.buffer, bytes.byteOffset) }
      : null
  } catch {
    return null
  }
}

/** w:panose1, w:family and w:pitch from the face's PANOSE, or nothing it cannot say */
export function faceClass(bytes: Uint8Array): { panose?: string; family?: string; pitch?: string } {
  const os2 = os2Of(bytes)
  if (!os2 || os2.length < 42) return {}
  const panose = Array.from({ length: 10 }, (_, i) => os2.v.getUint8(os2.at + 32 + i))
  if (panose.every((b) => b === 0)) return {}
  const hex = panose.map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('')
  const [kind, serif, , proportion] = panose
  // PANOSE family kind 2 is Latin text: its proportion 9 is monospaced, serif style 11–15 sans
  if (kind !== 2) {
    const family = kind === 3 ? 'script' : kind === 4 || kind === 5 ? 'decorative' : undefined
    return { panose: hex, ...(family ? { family } : {}) }
  }
  const fixed = proportion === 9
  const family = fixed
    ? 'modern'
    : serif >= 11 && serif <= 15
      ? 'swiss'
      : serif >= 2 && serif <= 10
        ? 'roman'
        : undefined
  return { panose: hex, ...(family ? { family } : {}), pitch: fixed ? 'fixed' : 'variable' }
}
