// SPDX-License-Identifier: Apache-2.0
// Text in any encoding the platform reads (docs/spec/conversions.md, Text encodings):
// `./text` for UTF-8 and UTF-16 with a BOM, then UTF-16 without one and the legacy
// encodings Windows writes. Kept out of `./text`, which the shell loads, so only the code
// that meets such a file loads it (docs/spec/conversions.md, Budgets). Only TextDecoder
// and TextEncoder: the legacy encoders are reverse tables built once from TextDecoder, no
// tables are shipped.
import {
  decode,
  decodeStrict,
  decodeText as decodeUnicodeText,
  decodeTextAs,
  encodeText as encodeUnicodeText,
  isUnicodeEncoding,
  tooManyControls,
  type DecodedText,
  type LegacyEncodingName,
  type TextEncodingName,
  type UnicodeEncodingName,
} from './text'

// Windows writes text in the system's legacy encoding, not UTF-8 (GBK on Chinese
// Windows, Shift_JIS on Japanese), so these are the candidates after UTF-8 fails. The other
// encodings are only read when chosen: a file in one opens as Western, which keeps its bytes.
const LEGACY_ENCODINGS: readonly LegacyEncodingName[] = [
  'gb18030',
  'shift_jis',
  'big5',
  'euc-kr',
  'windows-1252',
]
const SCORE_SAMPLE_BYTES = 1024 * 1024

/**
 * The text in these bytes, or null when they are binary. In order: a BOM; strict UTF-8;
 * UTF-16 without a BOM; binary is refused; then the legacy encodings are scored on the
 * first MiB and the best one decodes the whole file. `preferred` (from the UI language,
 * `LEGACY_ENCODING_BY_LANG`) breaks ties between them.
 */
export function decodeText(bytes: Uint8Array, preferred?: string): DecodedText | null {
  const unicode = decodeUnicodeText(bytes)
  if (unicode) return unicode
  // UTF-16 with a BOM that is not valid UTF-16
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))
    return null
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const nul = bytes.includes(0)
  const controls = tooManyControls(bytes.subarray(0, SCORE_SAMPLE_BYTES))
  // a UTF-8 BOM names the encoding: a broken sequence becomes U+FFFD, not another encoding
  if (!nul && !controls && bom) return decodeTextAs(bytes, 'utf-8')
  if (nul || controls) {
    const order = eastAsianUtf16(bytes) ?? (nul ? sniffUtf16WithoutBom(bytes) : null)
    const utf16 = order && decodeStrict(bytes, order, false)
    // read as UTF-16, binary shows its control characters: then even a few are too many
    return utf16 && !tooManyControls(utf16.text, 0) ? utf16 : null
  }
  return decodeTextAs(bytes, detectLegacyEncoding(bytes, preferred))
}

/** Text in any encoding this module reads; `./text`'s `isTextFile` takes UTF-8 and UTF-16 only. */
export function isTextFile(bytes: Uint8Array): boolean {
  return decodeText(bytes) !== null
}

/**
 * UTF-16 without a BOM (Excel writes it; editors strip it): NUL bytes then sit almost
 * only at odd offsets (little endian) or only at even ones (big endian).
 */
function sniffUtf16WithoutBom(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  if (bytes.length % 2 !== 0) return null
  const sample = bytes.subarray(0, Math.min(bytes.length, 64 * 1024))
  let even = 0
  let odd = 0
  for (let index = 0; index + 1 < sample.length; index += 2) {
    if (sample[index] === 0) even++
    if (sample[index + 1] === 0) odd++
  }
  if ((even + odd) * 20 < sample.length) return null
  if (odd > even && even * 4 <= odd) return 'utf-16le'
  if (even > odd && odd * 4 <= even) return 'utf-16be'
  return null
}

/**
 * Chinese, Japanese or Korean UTF-16 without a BOM: it has few NUL bytes, some at the other
 * parity (U+4E00, the full-width space), and its characters' low bytes look like controls. Nearly
 * all of it then reads as everyday characters in one byte order. Two ASCII letters read as an
 * ideograph too, so some characters must have a byte that is not ASCII.
 */
function eastAsianUtf16(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  const sample = bytes.subarray(0, 64 * 1024)
  let best: 'utf-16le' | 'utf-16be' | null = null
  let most = 0.9
  for (const order of ['utf-16le', 'utf-16be'] as const) {
    const text = decode(sample, order) ?? ''
    let everyday = 0
    let beyondAscii = 0
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index)
      const ascii = (code >= 0x20 && code < 0x7f) || code === 0x0a || code === 0x0d || code === 0x09
      // with the dashes, quotes and ellipsis of Chinese prose
      if (ascii || isEastAsian(code) || (code >= 0x2010 && code <= 0x2027)) everyday++
      if (code & 0x8080) beyondAscii++
    }
    if (everyday > text.length * most && beyondAscii * 8 > text.length) {
      best = order
      most = everyday / text.length
    }
  }
  return best
}

type DoubleByteName = 'gb18030' | 'shift_jis' | 'big5' | 'euc-kr'

// Where each double-byte standard put its everyday characters: rows of signs, then the first
// level of ideographs, or the syllables (lead bytes from-to, and the first trail byte). Other
// text read in that encoding lands mostly outside these rows. Big5's third row is left out:
// its bopomofo is what GBK's full-width punctuation reads as.
const EVERYDAY_ROWS: Readonly<Record<DoubleByteName, readonly [number, number, number][]>> = {
  gb18030: [
    [0xa1, 0xa3, 0xa1],
    [0xb0, 0xd7, 0xa1],
  ],
  shift_jis: [
    [0x81, 0x83, 0x40],
    [0x88, 0x98, 0x40],
  ],
  big5: [
    [0xa1, 0xa2, 0x40],
    [0xa4, 0xc6, 0x40],
  ],
  'euc-kr': [
    [0xa1, 0xa3, 0xa1],
    [0xb0, 0xc8, 0xa1],
  ],
}
const everydayCharacters = new Map<TextEncodingName, Set<string>>()

function everyday(encoding: DoubleByteName): Set<string> {
  let characters = everydayCharacters.get(encoding)
  if (!characters) {
    const bytes: number[] = []
    for (const [from, to, first] of EVERYDAY_ROWS[encoding])
      for (let lead = from; lead <= to; lead++)
        for (let trail = first; trail <= 0xfe; trail++) if (trail !== 0x7f) bytes.push(lead, trail)
    characters = new Set(decode(new Uint8Array(bytes), encoding))
    everydayCharacters.set(encoding, characters)
  }
  return characters
}

// The most frequent hangul syllables of Korean text. GBK's and EUC-KR's first rows are the
// same bytes: Chinese read as Korean spreads over all 2 350 syllables, real Korean is mostly
// these.
const COMMON_HANGUL = new Set(
  '이다는의에가을를하고지서기사한로어수도인나자리게대해들으은적시그정있요것보일전부상주마비만우무과니면라여내제아오구소장동성신경중위원생방화문학연모때까던습데었았겠할했합입당저말같많알없되된될더또용점번째명년월간안업실결관계회국세거운발물체개공행미본분후각터반식단'.split(
    '',
  ),
)

/**
 * How much of a reading is everyday text: a character of the encoding's everyday rows is
 * worth the bytes it was written in, a rare one nothing, a broken or control one less.
 * (docs/spec/conversions.md, Text encodings.)
 */
function score(text: string, encoding: TextEncodingName): number {
  const rows = encoding in EVERYDAY_ROWS ? everyday(encoding as DoubleByteName) : undefined
  let value = 0
  let index = 0
  for (const character of text) {
    const code = character.codePointAt(0)!
    const at = index
    index += character.length
    if ((code >= 0x20 && code < 0x7f) || code === 0x0a || code === 0x0d || code === 0x09) value += 1
    else if (encoding === 'windows-1252' && code > 0x7f) value += westernPoints(text, at, code)
    else if (code < 0xa0 || code === 0xfffd) value -= 10
    // no other text makes a whole UTF-8 sequence but by rare chance: a file cut in one stays UTF-8
    else if (encoding === 'utf-8') value += 4
    else if (code >= 0x1f000 && code <= 0x1faff) value += 4
    // GB18030 takes four bytes for a dingbat; in UTF-16 one is just an ASCII letter and & or '
    else if (code >= 0x2600 && code <= 0x27bf && encoding === 'gb18030' && !rows!.has(character))
      value += 4
    else if (encoding === 'euc-kr' && code >= 0xac00 && rows!.has(character))
      value += COMMON_HANGUL.has(character) ? 3 : 1.8
    else if (rows ? rows.has(character) : isEastAsian(code)) value += 2
  }
  return value
}

/** The blocks UTF-16 text without one NUL byte (no space, no line end) is written in. */
function isEastAsian(code: number): boolean {
  return (
    (code >= 0x3000 && code <= 0x30ff) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xff00 && code <= 0xffef)
  )
}

// the signs Windows-1252 has in 0x80-0x9F, without the rare ones (ƒ is half of a katakana)
const WESTERN_SIGNS = new Set('€„…Š‹ŒŽ‘’“”•–—™š›œžŸ')

/**
 * A Western character stands beside ASCII letters (Köln, d’onde, ¿Puedo); the halves of
 * double-byte characters stand beside each other. Inside a word it is worth more than its
 * byte: with the next letter it is also one everyday ideograph of Shift-JIS or Big5.
 */
function westernPoints(text: string, at: number, code: number): number {
  if ((code < 0xa0 || code > 0xff) && !WESTERN_SIGNS.has(text[at]!)) return 0
  const before = text.charCodeAt(at - 1)
  const opensWord = (code === 0xa1 || code === 0xbf) && !(before > 0x7f)
  const letters =
    Number(opensWord || isAsciiLetter(before)) + Number(isAsciiLetter(text.charCodeAt(at + 1)))
  return 0.5 + letters / 2
}

function isAsciiLetter(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)
}

/**
 * The encoding that reads these (not UTF-8) bytes as the most everyday text, scored on the
 * first MiB only: scoring every candidate over a 40 MB file took seconds. A tie goes to
 * `preferred`, then to the order of the candidates; UTF-16 comes last, since any two ASCII
 * letters are also one of its ideographs.
 */
export function detectLegacyEncoding(bytes: Uint8Array, preferred?: string): TextEncodingName {
  const sample = bytes.subarray(0, SCORE_SAMPLE_BYTES)
  let best: TextEncodingName = 'utf-8'
  let bestScore = score(decode(sample, 'utf-8') ?? '', 'utf-8')
  const known = LEGACY_ENCODINGS.find((encoding) => encoding === preferred)
  const candidates: TextEncodingName[] = [...LEGACY_ENCODINGS, 'utf-16le', 'utf-16be']
  if (known) candidates.unshift(known)
  for (const encoding of candidates) {
    const candidate = decode(sample, encoding)
    if (candidate === null) continue
    const candidateScore = score(candidate, encoding)
    if (candidateScore > bestScore) {
      best = encoding
      bestScore = candidateScore
    }
  }
  return best
}

/** the letters beyond ASCII of the languages Windows-1252 is for, by group */
const WESTERN = [
  'àâçéèêëîïôœùûü',
  'äöüßéà',
  'áéíóúüñç',
  'ãõáâàéêíóôúç',
  'àéèìíîòóùú',
  'àéèíïòóúüç',
  'åäöæøéüàó',
  'áéëïíóöúüèê',
  'áéíóúýþæöð',
]
/** the most frequent characters of Chinese text, in simplified and in traditional form */
const COMMON_HANZI = new Set(
  '的一是不了在有我他这中大来上个国到说们为子和你地出道也时年得就那要下以生会自着去之过家学对可她里后小么心多天而能好都然没日于起还发成事只作当想看文无开手用主行方又如前所本见经头面公同三已老从动两长知样现分将外但身些与高意进把法此实回二月明走谢很吗什哪谁這來個國說們為時會著過學對裡後麼沒於還發當無開見經頭從動兩長樣現將與進實謝嗎誰',
)

/**
 * Whether the encoding `decodeText` found is no more than a guess. It tells apart the encodings
 * of East Asia and of Western Europe only; text in any other one (Cyrillic, Greek, Turkish,
 * Thai…) comes out as one of those, without a meaning.
 */
export function isDoubtful({ text, encoding }: DecodedText): boolean {
  if (isUnicodeEncoding(encoding)) return false
  const sample = text.slice(0, SCORE_SAMPLE_BYTES)
  if (encoding === 'windows-1252') {
    const letters = sample.toLowerCase().match(/[ß-öø-ÿœšž]/g) ?? []
    const others = WESTERN.map((own) => letters.filter((letter) => !own.includes(letter)).length)
    // a foreign name now and then is no doubt
    return Math.min(...others) > letters.length / 10
  }
  const letters = sample.match(/[\u3041-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) ?? []
  const common = letters.filter(
    (letter) =>
      COMMON_HANZI.has(letter) ||
      COMMON_HANGUL.has(letter) ||
      (letter < '\u3400' && encoding === 'shift_jis'),
  )
  return common.length < letters.length / 5
}

/**
 * The text written in an encoding, with or without its BOM. A legacy encoding returns
 * null when the text has a character it cannot hold.
 */
export function encodeText(text: string, encoding: UnicodeEncodingName, bom: boolean): Uint8Array
export function encodeText(
  text: string,
  encoding: TextEncodingName,
  bom: boolean,
): Uint8Array | null
export function encodeText(
  text: string,
  encoding: TextEncodingName,
  bom: boolean,
): Uint8Array | null {
  return isUnicodeEncoding(encoding)
    ? encodeUnicodeText(text, encoding, bom)
    : encodeLegacy(text, encoding)
}

const reverseTables = new Map<LegacyEncodingName, Map<number, number>>()

// GB18030's four-byte forms count up from 81 30 81 30: index i is the bytes
// 0x81 + i / 12600, 0x30 + i / 1260 % 10, 0x81 + i / 10 % 126, 0x30 + i % 10. The BMP
// takes indexes 0 to 39419 (FOUR_BYTE_BMP), U+10000 and up run from 189000 in order.
const FOUR_BYTE_BMP = 39420
const FOUR_BYTE_ABOVE_BMP = 189000
const FOUR_BYTE = 0x10000

function fourBytes(index: number): number[] {
  return [
    0x81 + Math.floor(index / 12600),
    0x30 + (Math.floor(index / 1260) % 10),
    0x81 + (Math.floor(index / 10) % 126),
    0x30 + (index % 10),
  ]
}

/**
 * Code point → bytes (one byte, or lead << 8 | trail) for a legacy encoding, built
 * once by decoding every single byte and every lead/trail pair; for GB18030 also every
 * four-byte form of the BMP, stored as FOUR_BYTE + its index, and for EUC-JP the rarer
 * characters it writes as 0x8f and a pair.
 */
function reverseTable(encoding: LegacyEncodingName): Map<number, number> {
  const cached = reverseTables.get(encoding)
  if (cached) return cached
  const table = new Map<number, number>()
  const decoder = new TextDecoder(encoding)
  const add = (text: string, value: number) => {
    const code = text.codePointAt(0)!
    if (text.length === 0 || code === 0xfffd || String.fromCodePoint(code) !== text) return
    // of a character's codes the first, but for those the standard's encoder never writes: the
    // one-byte euro, NEC's copy of IBM's characters (0xED-0xEF), six signs of Big5
    const first = table.get(code) ?? 0x80
    const copied = encoding === 'shift_jis' && first >= 0xed00 && first < 0xf000
    if (first === 0x80 || copied || (encoding === 'big5' && '═╞╡╪十卅'.includes(text)))
      table.set(code, value)
  }
  const one = new Uint8Array(1)
  for (let byte = 0x80; byte <= 0xff; byte++) {
    one[0] = byte
    add(decoder.decode(one), byte)
  }
  // in a single-byte encoding a pair is two characters, which `add` leaves out
  const pair = new Uint8Array(2)
  for (let lead = 0x81; lead <= 0xfe; lead++) {
    pair[0] = lead
    for (let trail = 0x40; trail <= 0xfe; trail++) {
      if (trail === 0x7f) continue
      pair[1] = trail
      add(decoder.decode(pair), (lead << 8) | trail)
    }
  }
  if (encoding === 'euc-jp')
    for (let lead = 0xa1; lead <= 0xfe; lead++)
      for (let trail = 0xa1; trail <= 0xfe; trail++)
        add(decoder.decode(Uint8Array.of(0x8f, lead, trail)), (0x8f << 16) | (lead << 8) | trail)
  if (encoding === 'gb18030') {
    // every index below FOUR_BYTE_BMP is a character, U+FFFD itself included
    for (let index = 0; index < FOUR_BYTE_BMP; index++) {
      const code = decoder.decode(new Uint8Array(fourBytes(index))).codePointAt(0)!
      if (!table.has(code)) table.set(code, FOUR_BYTE + index)
    }
  }
  reverseTables.set(encoding, table)
  return table
}

function encodeLegacy(text: string, encoding: LegacyEncodingName): Uint8Array | null {
  let table: Map<number, number> | undefined
  const out = new Uint8Array(text.length * (encoding === 'gb18030' ? 4 : 3))
  let length = 0
  for (const character of text) {
    const code = character.codePointAt(0)!
    if (code < 0x80) {
      out[length++] = code
      continue
    }
    if (code >= 0x10000 && encoding === 'gb18030') {
      for (const byte of fourBytes(FOUR_BYTE_ABOVE_BMP + code - 0x10000)) out[length++] = byte
      continue
    }
    table ??= reverseTable(encoding)
    const value = table.get(code)
    if (value === undefined) return null
    if (encoding === 'gb18030' && value >= FOUR_BYTE) {
      for (const byte of fourBytes(value - FOUR_BYTE)) out[length++] = byte
      continue
    }
    if (value > 0xffff) out[length++] = value >> 16
    if (value > 0xff) out[length++] = (value >> 8) & 0xff
    out[length++] = value & 0xff
  }
  return out.slice(0, length)
}
