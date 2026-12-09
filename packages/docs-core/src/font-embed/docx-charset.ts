// SPDX-License-Identifier: Apache-2.0
/**
 * The `w:charset`, `w:panose1`, `w:family` and `w:pitch` of an embedded font's font table
 * entry (docs/spec/font-embedding.md, section 5). Word draws East Asian text with an
 * embedded face only when the entry names an East Asian charset.
 */
import { table } from '@gladoffice/fonts/sfnt'

/** Charsets as w:charset writes them: the Windows charset byte in hex. */
export type Charset = '00' | '80' | '81' | '86' | '88'

/** the charset of a `w:lang w:eastAsia` value, or undefined for a language without one */
export function charsetOfLang(lang: string | undefined): Charset | undefined {
  if (!lang) return undefined
  if (/^zh[-_](?:TW|HK|MO|Hant)\b/i.test(lang)) return '88'
  if (/^zh\b/i.test(lang)) return '86'
  if (/^ja\b/i.test(lang)) return '80'
  if (/^ko\b/i.test(lang)) return '81'
  return undefined
}

/** the charset a character alone gives away: kana Japanese, Hangul Korean */
export function charsetOfChar(cp: number): Charset | undefined {
  if ((cp >= 0x3040 && cp <= 0x30ff) || (cp >= 0x31f0 && cp <= 0x31ff)) return '80'
  if (
    (cp >= 0x1100 && cp <= 0x11ff) ||
    (cp >= 0x3130 && cp <= 0x318f) ||
    (cp >= 0xa960 && cp <= 0xa97f) ||
    (cp >= 0xac00 && cp <= 0xd7ff)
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

// ulCodePageRange1 bits; a CJK face often sets several, so the order decides
const CODE_PAGE_BITS: [bit: number, charset: Charset][] = [
  [18, '86'],
  [20, '88'],
  [17, '80'],
  [19, '81'],
]

/** the East Asian charset the faces' OS/2 code page bits name, else '00' */
export function faceCharset(faces: readonly Uint8Array[]): Charset {
  let bits = 0
  for (const bytes of faces) {
    const os2 = os2Of(bytes)
    if (os2 && os2.v.getUint16(os2.at) >= 1 && os2.length >= 86)
      bits |= os2.v.getUint32(os2.at + 78)
  }
  return CODE_PAGE_BITS.find(([bit]) => bits & (1 << bit))?.[1] ?? '00'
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
