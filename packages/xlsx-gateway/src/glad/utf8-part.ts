// SPDX-License-Identifier: Apache-2.0
// A package part stored as UTF-16, which the Open Packaging Conventions allow and Excel opens
// (docs/spec/editors/spreadsheet.md, A workbook part in UTF-16). Every reader here takes UTF-8.

/** `bytes` as UTF-8 when they are XML in UTF-16, told by its byte order mark or its `<?`; else null */
export function utf8Part(bytes: Uint8Array): Uint8Array | null {
  const [a, b, c, d] = bytes
  const big = (a === 0xfe && b === 0xff) || (a === 0 && b === 0x3c && c === 0 && d === 0x3f)
  const little = (a === 0xff && b === 0xfe) || (a === 0x3c && b === 0 && c === 0x3f && d === 0)
  if (!big && !little) return null
  const text = new TextDecoder(big ? 'utf-16be' : 'utf-16le').decode(bytes)
  return new TextEncoder().encode(
    text.replace(/^(<\?xml\s[^>]*?encoding\s*=\s*)(?:"[^"]*"|'[^']*')/, '$1"UTF-8"'),
  )
}
