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
// Windows, Shift_JIS on Japanese), so these are the candidates after UTF-8 fails.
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
  if (nul) {
    const order = sniffUtf16WithoutBom(bytes)
    const utf16 = order && decodeStrict(bytes, order, false)
    // read as UTF-16, binary shows its control characters: then even a few are too many
    return utf16 && !tooManyControls(utf16.text, 0) ? utf16 : null
  }
  if (controls) return null
  const encoding = detectLegacyEncoding(bytes, preferred)
  return { text: decode(bytes, encoding) ?? '', encoding, bom: false }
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

// The most frequent hangul syllables of Korean text. Chinese text read as EUC-KR also
// turns into hangul (GB2312's first rows sit where EUC-KR keeps it), but spread over all
// 2 350 syllables and mixed with hanja; real Korean is mostly these.
const COMMON_HANGUL = new Set(
  '이다는의에가을를하고지서기사한로어수도인나자리게대해들으은적시그정있요것보일전부상주마비만우무과니면라여내제아오구소장동성신경중위원생방화문학연모때까던습데었았겠할했합입당저말같많알없되된될더또용점번째명년월간안업실결관계회국세거운발물체개공행미본분후각터반식단'.split(
    '',
  ),
)

/**
 * How plausible a decoding is: CJK and ASCII good, replacement and control characters
 * bad. Kana and common hangul count more than an ideograph: GB18030 reads the bytes of
 * Shift-JIS and EUC-KR text as ideographs too, and without these the tie went to GBK
 * whatever the text was (docs/spec/conversions.md, Text encodings).
 */
function score(text: string): number {
  let value = 0
  let index = 0
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0
    const at = index
    index += character.length
    if (character === '\uFFFD') value -= 20
    // an emoji or dingbat: GB18030 writes it in four bytes, which UTF-16 reads as two
    // rare ideographs (at most 3 each); a file holding little else went to UTF-16
    else if ((code >= 0x1f000 && code <= 0x1faff) || (code >= 0x2600 && code <= 0x27bf)) value += 7
    else if (code < 0x20 && character !== '\n' && character !== '\r' && character !== '\t')
      value -= 10
    else if (code < 0x7f) value += 1
    // an accented Latin letter inside a word (München, Fläche, Ação): the signature of
    // Windows-1252 text. Its byte and the letter after it also form a valid GBK or Big5
    // pair, which read as one ideograph would otherwise outscore it; double-byte text
    // read as Windows-1252 seldom puts such a letter inside an ASCII word.
    else if (isLatinLetter(code) && insideLatinWord(text, at)) value += 3
    // half-width katakana is the signature of double-byte text misread as
    // Shift_JIS, and near-absent from real text: never a good sign
    else if (code >= 0xff61 && code <= 0xff9f) value -= 2
    // bopomofo is how Big5 reads GBK's full-width punctuation (，：；), and rare in real
    // text: without this GBK dialogue (“” —— ……) scored higher as Big5
    else if (code >= 0x3105 && code <= 0x312f) value -= 2
    // hiragana and katakana: Japanese text, which GB18030 reads as rare ideographs
    else if (code >= 0x3041 && code <= 0x30ff) value += 3
    else if (code >= 0xac00 && code <= 0xd7af) value += COMMON_HANGUL.has(character) ? 3 : 1
    else if (
      (code >= 0x3000 && code <= 0x9fff) || // CJK punctuation, unified ideographs
      (code >= 0xff00 && code <= 0xffef) // full-width forms
    )
      value += 2
  }
  return value
}

function isAsciiLetter(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)
}

/** À-ÿ without × and ÷: the accented letters of Windows-1252. */
function isLatinLetter(code: number): boolean {
  return code >= 0xc0 && code <= 0xff && code !== 0xd7 && code !== 0xf7
}

/** Letters on both sides of `at`, at least one of them ASCII. */
function insideLatinWord(text: string, at: number): boolean {
  const before = text.charCodeAt(at - 1)
  const after = text.charCodeAt(at + 1)
  const letter = (code: number) => isAsciiLetter(code) || isLatinLetter(code)
  return letter(before) && letter(after) && (isAsciiLetter(before) || isAsciiLetter(after))
}

/**
 * The encoding that reads these (not UTF-8) bytes most plausibly, scored on the first
 * MiB only: scoring every candidate over a 40 MB file took seconds. UTF-16 is a
 * candidate too: text that is almost all non-ASCII carries almost no NUL bytes. Ties
 * go to `preferred`, then to the order of the candidates.
 */
export function detectLegacyEncoding(bytes: Uint8Array, preferred?: string): TextEncodingName {
  const sample = bytes.subarray(0, SCORE_SAMPLE_BYTES)
  let best: TextEncodingName = 'utf-8'
  let bestScore = score(decode(sample, 'utf-8') ?? '')
  const known = LEGACY_ENCODINGS.find((encoding) => encoding === preferred)
  const candidates: TextEncodingName[] = ['utf-16le', 'utf-16be']
  if (known) candidates.push(known)
  candidates.push(...LEGACY_ENCODINGS)
  for (const encoding of candidates) {
    const candidate = decode(sample, encoding)
    if (candidate === null) continue
    const candidateScore = score(candidate)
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
 * four-byte form of the BMP, stored as FOUR_BYTE + its index.
 */
function reverseTable(encoding: LegacyEncodingName): Map<number, number> {
  const cached = reverseTables.get(encoding)
  if (cached) return cached
  const table = new Map<number, number>()
  const decoder = new TextDecoder(encoding)
  const add = (text: string, value: number) => {
    const code = text.codePointAt(0)!
    if (text.length === 0 || code === 0xfffd || String.fromCodePoint(code) !== text) return
    if (!table.has(code)) table.set(code, value)
  }
  const one = new Uint8Array(1)
  for (let byte = 0x80; byte <= 0xff; byte++) {
    one[0] = byte
    add(decoder.decode(one), byte)
  }
  if (!encoding.startsWith('windows-')) {
    const pair = new Uint8Array(2)
    for (let lead = 0x81; lead <= 0xfe; lead++) {
      pair[0] = lead
      for (let trail = 0x40; trail <= 0xfe; trail++) {
        if (trail === 0x7f) continue
        pair[1] = trail
        add(decoder.decode(pair), (lead << 8) | trail)
      }
    }
  }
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
  const out = new Uint8Array(text.length * (encoding === 'gb18030' ? 4 : 2))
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
    if (value >= FOUR_BYTE) {
      for (const byte of fourBytes(value - FOUR_BYTE)) out[length++] = byte
      continue
    }
    if (value > 0xff) out[length++] = value >> 8
    out[length++] = value & 0xff
  }
  return out.slice(0, length)
}
