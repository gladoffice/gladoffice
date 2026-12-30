// SPDX-License-Identifier: Apache-2.0
// Plain-text files: which bytes count as text, and how to read and write them
// without changing an unedited file. This module reads UTF-8 and UTF-16 with a BOM and
// stays small, since the shell needs it; legacy encodings, UTF-16 without a BOM and the
// legacy encoders are in `./text-legacy`, loaded by the code that needs them
// (docs/spec/conversions.md, Budgets).

export const MERGE_FIELD = /\{\{\s*([^{}]+?)\s*\}\}/g

export type UnicodeEncodingName = 'utf-8' | 'utf-16le' | 'utf-16be'
export type TextEncodingName = keyof typeof TEXT_ENCODING_LABELS
export type LegacyEncodingName = Exclude<TextEncodingName, UnicodeEncodingName>
export interface DecodedText {
  text: string
  encoding: TextEncodingName
  bom: boolean
  /** Some bytes are not valid in the encoding: each reads as U+FFFD, and a save loses it. */
  lossy?: true
}

/** Every encoding offered and what the UI calls it; these names are not translated. */
export const TEXT_ENCODING_LABELS = {
  'utf-8': 'UTF-8',
  'utf-16le': 'UTF-16 LE',
  'utf-16be': 'UTF-16 BE',
  gb18030: 'GBK (GB18030)',
  big5: 'Big5',
  shift_jis: 'Shift-JIS',
  'euc-jp': 'EUC-JP',
  'euc-kr': 'EUC-KR',
  'windows-1252': 'Western (Windows-1252)',
  'windows-1250': 'Central European (Windows-1250)',
  'iso-8859-2': 'ISO-8859-2',
  'windows-1251': 'Cyrillic (Windows-1251)',
  'koi8-r': 'KOI8-R',
  'windows-1253': 'Greek (Windows-1253)',
  'windows-1254': 'Turkish (Windows-1254)',
  'windows-1255': 'Hebrew (Windows-1255)',
  'windows-1256': 'Arabic (Windows-1256)',
  'windows-1257': 'Baltic (Windows-1257)',
  'windows-1258': 'Vietnamese (Windows-1258)',
  'windows-874': 'Thai (Windows-874)',
} as const

/** in the order the pickers list them */
export const TEXT_ENCODINGS = Object.keys(TEXT_ENCODING_LABELS) as readonly TextEncodingName[]

/** The UI language breaks ties between equally plausible legacy decodings. */
export const LEGACY_ENCODING_BY_LANG: Readonly<Record<string, LegacyEncodingName>> = {
  zh: 'gb18030',
  'zh-TW': 'big5',
  ja: 'shift_jis',
  ko: 'euc-kr',
}

const SAMPLE_BYTES = 1024 * 1024

/** The bytes read in an encoding; null when `fatal` and they are not valid in it. */
export function decode(
  bytes: Uint8Array,
  encoding: TextEncodingName,
  fatal = false,
): string | null {
  try {
    return new TextDecoder(encoding, { fatal, ignoreBOM: true }).decode(bytes)
  } catch {
    return null
  }
}

export function decodeStrict<E extends TextEncodingName>(
  bytes: Uint8Array,
  encoding: E,
  bom: boolean,
): (DecodedText & { encoding: E }) | null {
  const text = decode(bytes, encoding, true)
  return text === null ? null : { text, encoding, bom }
}

/** More than a few C0 control bytes other than tab, LF, CR, FF and ESC. */
export function tooManyControls(sample: Uint8Array | string, few = 8): boolean {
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
 * The text in these bytes when they are UTF-16 with a BOM or UTF-8 (with or without a
 * BOM), else null: binary, or another encoding (`./text-legacy` reads those).
 */
export function decodeText(
  bytes: Uint8Array,
): (DecodedText & { encoding: UnicodeEncodingName }) | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return decodeStrict(bytes.subarray(2), 'utf-16le', true)
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return decodeStrict(bytes.subarray(2), 'utf-16be', true)
  // NUL never appears in UTF-8 or legacy text; it is the cheapest sign of binary data,
  // anywhere in the file (a binary part can start with a valid-looking text header)
  if (bytes.includes(0) || tooManyControls(bytes.subarray(0, SAMPLE_BYTES))) return null
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  return decodeStrict(bom ? bytes.subarray(3) : bytes, 'utf-8', bom)
}

/**
 * As `decodeText`; an HTML file that is no valid UTF-8 is read by its meta charset. Text that is
 * valid UTF-8 is UTF-8 whatever the label says: many exported pages keep an old label.
 */
export function decodeImportText(bytes: Uint8Array, html = false): DecodedText | null {
  const decoded = decodeText(bytes)
  if (!html || decoded) return decoded
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024))
  const label = /<meta\b[^>]*\bcharset\s*=\s*["']?\s*([\w.-]+)/i.exec(head)?.[1]
  if (!label) return null
  try {
    const name = new TextDecoder(label).encoding
    const encoding = TEXT_ENCODINGS.find((e) => e === (name === 'gbk' ? 'gb18030' : name))
    if (encoding) return decodeTextAs(bytes, encoding)
  } catch {
    // Unknown charset labels leave detection to the ordinary reader.
  }
  return null
}

/** The bytes read in a named encoding, a matching BOM skipped; never fails. */
export function decodeTextAs(bytes: Uint8Array, encoding: TextEncodingName): DecodedText {
  const bom =
    (encoding === 'utf-8' && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) ||
    (encoding === 'utf-16le' && bytes[0] === 0xff && bytes[1] === 0xfe) ||
    (encoding === 'utf-16be' && bytes[0] === 0xfe && bytes[1] === 0xff)
  const body = bom ? bytes.subarray(encoding === 'utf-8' ? 3 : 2) : bytes
  const text = decode(body, encoding) ?? ''
  // the file may hold a U+FFFD of its own, which is no loss
  const lossy = text.includes('\ufffd') && decode(body, encoding, true) === null
  return { text, encoding, bom, ...(lossy ? { lossy } : {}) }
}

/** UTF-8 or UTF-16 text; `./text-legacy` also takes legacy text, and UTF-16 without a BOM. */
export function isTextFile(bytes: Uint8Array): boolean {
  return decodeText(bytes) !== null
}

/** The text written in UTF-8 or UTF-16, with or without its BOM. */
export function encodeText(text: string, encoding: UnicodeEncodingName, bom: boolean): Uint8Array {
  if (encoding === 'utf-8') {
    const body = new TextEncoder().encode(text)
    if (!bom) return body
    const out = new Uint8Array(body.length + 3)
    out.set([0xef, 0xbb, 0xbf])
    out.set(body, 3)
    return out
  }
  const prefix = bom ? 2 : 0
  const out = new Uint8Array(prefix + text.length * 2)
  if (bom) out.set(encoding === 'utf-16le' ? [0xff, 0xfe] : [0xfe, 0xff])
  const view = new DataView(out.buffer)
  for (let index = 0; index < text.length; index++)
    view.setUint16(prefix + index * 2, text.charCodeAt(index), encoding === 'utf-16le')
  return out
}

export const isUnicodeEncoding = (encoding: TextEncodingName): encoding is UnicodeEncodingName =>
  encoding === 'utf-8' || encoding === 'utf-16le' || encoding === 'utf-16be'
