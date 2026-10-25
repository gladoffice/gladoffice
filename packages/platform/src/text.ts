// SPDX-License-Identifier: Apache-2.0
// Plain-text files: which bytes count as text, and how to read and write them
// without changing an unedited file.

export type TextEncodingName = 'utf-8' | 'utf-16le' | 'utf-16be'
export interface DecodedText {
  text: string
  encoding: TextEncodingName
  bom: boolean
}

/** The text in these bytes, or null when they are binary or not UTF-8/UTF-16. */
export function decodeText(bytes: Uint8Array): DecodedText | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decodeWith(bytes.subarray(2), 'utf-16le', true)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decodeWith(bytes.subarray(2), 'utf-16be', true)
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  // NUL never appears in UTF-8 text; it is the cheapest sign of binary data, anywhere in
  // the file (a binary part can start with a valid-looking text header)
  if (bytes.includes(0)) return null
  return decodeWith(bom ? bytes.subarray(3) : bytes, 'utf-8', bom)
}

function decodeWith(
  bytes: Uint8Array,
  encoding: TextEncodingName,
  bom: boolean,
): DecodedText | null {
  try {
    const text = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes)
    return { text, encoding, bom }
  } catch {
    return null
  }
}

export function isTextFile(bytes: Uint8Array): boolean {
  return decodeText(bytes) !== null
}

export function encodeText(text: string, encoding: TextEncodingName, bom: boolean): Uint8Array {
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
