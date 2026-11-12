// SPDX-License-Identifier: Apache-2.0
// Plain-text files: which bytes count as text, and how to read and write them
// without changing an unedited file. Only TextDecoder and TextEncoder: the legacy
// encoders are reverse tables built once from TextDecoder, no tables are shipped.

export type UnicodeEncodingName = 'utf-8' | 'utf-16le' | 'utf-16be'
export type LegacyEncodingName = 'gb18030' | 'big5' | 'shift_jis' | 'euc-kr' | 'windows-1252'
export type TextEncodingName = UnicodeEncodingName | LegacyEncodingName
export interface DecodedText {
  text: string
  encoding: TextEncodingName
  bom: boolean
}

export const TEXT_ENCODINGS: readonly TextEncodingName[] = [
  'utf-8',
  'utf-16le',
  'utf-16be',
  'gb18030',
  'big5',
  'shift_jis',
  'euc-kr',
  'windows-1252',
]

/** What the UI calls each encoding; these names are not translated. */
export const TEXT_ENCODING_LABELS: Readonly<Record<TextEncodingName, string>> = {
  'utf-8': 'UTF-8',
  'utf-16le': 'UTF-16 LE',
  'utf-16be': 'UTF-16 BE',
  gb18030: 'GBK (GB18030)',
  big5: 'Big5',
  shift_jis: 'Shift-JIS',
  'euc-kr': 'EUC-KR',
  'windows-1252': 'Western (Windows-1252)',
}

/** The UI language breaks ties between equally plausible legacy decodings. */
export const LEGACY_ENCODING_BY_LANG: Readonly<Record<string, LegacyEncodingName>> = {
  zh: 'gb18030',
  'zh-TW': 'big5',
  ja: 'shift_jis',
  ko: 'euc-kr',
}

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

function decode(bytes: Uint8Array, encoding: TextEncodingName, fatal = false): string | null {
  try {
    return new TextDecoder(encoding, { fatal, ignoreBOM: true }).decode(bytes)
  } catch {
    return null
  }
}

/**
 * The text in these bytes, or null when they are binary. In order: a BOM; strict UTF-8;
 * UTF-16 without a BOM; binary is refused; then the legacy encodings are scored on the
 * first MiB and the best one decodes the whole file. `preferred` (from the UI language,
 * `LEGACY_ENCODING_BY_LANG`) breaks ties between them.
 */
export function decodeText(bytes: Uint8Array, preferred?: string): DecodedText | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return decodeStrict(bytes.subarray(2), 'utf-16le', true)
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return decodeStrict(bytes.subarray(2), 'utf-16be', true)
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  // NUL never appears in UTF-8 or legacy text; it is the cheapest sign of binary data,
  // anywhere in the file (a binary part can start with a valid-looking text header)
  const nul = bytes.includes(0)
  const controls = tooManyControls(bytes.subarray(0, SCORE_SAMPLE_BYTES))
  if (!nul && !controls) {
    const utf8 = decodeStrict(bom ? bytes.subarray(3) : bytes, 'utf-8', bom)
    if (utf8) return utf8
    // a UTF-8 BOM names the encoding: a broken sequence becomes U+FFFD, not another encoding
    if (bom) return decodeTextAs(bytes, 'utf-8')
  }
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

/** The bytes read in a named encoding, a matching BOM skipped; never fails. */
export function decodeTextAs(bytes: Uint8Array, encoding: TextEncodingName): DecodedText {
  const bom =
    (encoding === 'utf-8' && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) ||
    (encoding === 'utf-16le' && bytes[0] === 0xff && bytes[1] === 0xfe) ||
    (encoding === 'utf-16be' && bytes[0] === 0xfe && bytes[1] === 0xff)
  const body = bom ? bytes.subarray(encoding === 'utf-8' ? 3 : 2) : bytes
  return { text: decode(body, encoding) ?? '', encoding, bom }
}

function decodeStrict(
  bytes: Uint8Array,
  encoding: TextEncodingName,
  bom: boolean,
): DecodedText | null {
  const text = decode(bytes, encoding, true)
  return text === null ? null : { text, encoding, bom }
}

/** More than a few C0 control bytes other than tab, LF, CR, FF and ESC. */
function tooManyControls(sample: Uint8Array | string, few = 8): boolean {
  let count = 0
  const length = sample.length
  for (let index = 0; index < length; index++) {
    const code = typeof sample === 'string' ? sample.charCodeAt(index) : sample[index]!
    if (code < 0x20 && code !== 0 && code !== 9 && code !== 10 && code !== 12 && code !== 13)
      if (code !== 0x1b) count++
  }
  return count > few && count * 1000 > length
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

/** How plausible a decoding is: CJK and ASCII good, replacement and control characters bad. */
function score(text: string): number {
  let value = 0
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0
    if (character === '\ufffd') value -= 20
    else if (code < 0x20 && character !== '\n' && character !== '\r' && character !== '\t')
      value -= 10
    else if (code < 0x7f) value += 1
    // half-width katakana is the signature of double-byte text misread as
    // Shift_JIS, and near-absent from real text: never a good sign
    else if (code >= 0xff61 && code <= 0xff9f) value -= 2
    else if (
      (code >= 0x3000 && code <= 0x9fff) || // CJK punctuation, kana, unified ideographs
      (code >= 0xac00 && code <= 0xd7af) || // hangul
      (code >= 0xff00 && code <= 0xffef) // full-width forms
    )
      value += 2
  }
  return value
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

export function isTextFile(bytes: Uint8Array): boolean {
  return decodeText(bytes) !== null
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
  if (encoding === 'utf-8') {
    const body = new TextEncoder().encode(text)
    if (!bom) return body
    const out = new Uint8Array(body.length + 3)
    out.set([0xef, 0xbb, 0xbf])
    out.set(body, 3)
    return out
  }
  if (encoding === 'utf-16le' || encoding === 'utf-16be') {
    const prefix = bom ? 2 : 0
    const out = new Uint8Array(prefix + text.length * 2)
    if (bom) out.set(encoding === 'utf-16le' ? [0xff, 0xfe] : [0xfe, 0xff])
    const view = new DataView(out.buffer)
    for (let index = 0; index < text.length; index++)
      view.setUint16(prefix + index * 2, text.charCodeAt(index), encoding === 'utf-16le')
    return out
  }
  return encodeLegacy(text, encoding)
}

const reverseTables = new Map<LegacyEncodingName, Map<number, number>>()

/**
 * Code point → bytes (one byte, or lead << 8 | trail) for a legacy encoding, built
 * once by decoding every single byte and every lead/trail pair. GB18030's four-byte
 * forms are left out: such a character counts as one the encoding cannot hold.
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
  if (encoding !== 'windows-1252') {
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
  reverseTables.set(encoding, table)
  return table
}

function encodeLegacy(text: string, encoding: LegacyEncodingName): Uint8Array | null {
  let table: Map<number, number> | undefined
  const out = new Uint8Array(text.length * 2)
  let length = 0
  for (const character of text) {
    const code = character.codePointAt(0)!
    if (code < 0x80) {
      out[length++] = code
      continue
    }
    table ??= reverseTable(encoding)
    const value = table.get(code)
    if (value === undefined) return null
    if (value > 0xff) out[length++] = value >> 8
    out[length++] = value & 0xff
  }
  return out.slice(0, length)
}
