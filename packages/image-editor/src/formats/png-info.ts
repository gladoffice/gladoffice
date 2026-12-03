// SPDX-License-Identifier: Apache-2.0
// A picture's Info in a PNG (docs/spec/image-editor.md, Formats › Info): written as iTXt
// chunks right after IHDR, read back from tEXt and iTXt. Loaded on use (a PNG save of a
// picture with Info, a PNG open that has text chunks).
import { concat, pngChunk } from '@gladoffice/platform/png'
import {
  cleanMetadata,
  isSpdxExpression,
  joinList,
  readMetadata,
  splitNames,
} from '@gladoffice/gladformat/metadata'
import type { ImageInfo } from '../agent/info'

/** the PNG keywords and their text, in the order written */
function keywordsOf(info: ImageInfo): [string, string][] {
  const out: [string, string | undefined][] = [
    ['Title', info.title],
    ['Author', info.authors?.length ? joinList(info.authors.map((a) => a.name)) : undefined],
    ['Description', info.description],
    ['Copyright', info.license ?? info.licenseText],
    ['Source', info.source],
  ]
  return out.filter((e): e is [string, string] => !!e[1])
}

const utf8 = new TextEncoder()
const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))

/** `png` with `info` as iTXt chunks after IHDR; `png` itself without info */
export function withPngInfo(png: Uint8Array, info: ImageInfo | undefined): Uint8Array {
  const entries = info ? keywordsOf(cleanMetadata(info)) : []
  if (!entries.length) return png
  // IHDR is the first chunk: its length, type, data and CRC after the 8-byte signature
  const end = 8 + 12 + new DataView(png.buffer, png.byteOffset).getUint32(8)
  const chunks = entries.map(([keyword, text]) =>
    // keyword, NUL, not compressed, method 0, no language tag, no translated keyword
    pngChunk('iTXt', concat([latin1(keyword), [0, 0, 0, 0, 0], utf8.encode(text)])),
  )
  return concat([png.subarray(0, end), ...chunks, png.subarray(end)])
}

const isPng = (b: Uint8Array) =>
  b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47

/** the keyword and text of each tEXt and uncompressed iTXt chunk */
function pngTexts(b: Uint8Array): [string, string][] {
  if (!isPng(b)) return []
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const out: [string, string][] = []
  for (let at = 8; at + 12 <= b.length;) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...b.subarray(at + 4, at + 8))
    const data = b.subarray(at + 8, Math.min(b.length, at + 8 + length))
    at += 12 + length
    if (type === 'IEND') break
    if (type !== 'tEXt' && type !== 'iTXt') continue
    const nul = data.indexOf(0)
    if (nul < 1) continue
    const keyword = String.fromCharCode(...data.subarray(0, nul))
    if (type === 'tEXt') {
      out.push([keyword, new TextDecoder('latin1').decode(data.subarray(nul + 1))])
      continue
    }
    // compressed iTXt is not read
    if (data[nul + 1] !== 0) continue
    const lang = data.indexOf(0, nul + 3)
    const translated = lang < 0 ? -1 : data.indexOf(0, lang + 1)
    if (translated < 0) continue
    out.push([keyword, new TextDecoder().decode(data.subarray(translated + 1))])
  }
  return out
}

/** the Info a PNG's text chunks hold, or undefined */
export function readPngInfo(png: Uint8Array): ImageInfo | undefined {
  const raw: Record<string, unknown> = {}
  for (const [keyword, text] of pngTexts(png)) {
    if (!text) continue
    if (keyword === 'Title') raw.title = text
    else if (keyword === 'Description') raw.description = text
    else if (keyword === 'Source') raw.source = text
    else if (keyword === 'Author') raw.authors = splitNames(text).map((name) => ({ name }))
    else if (keyword === 'Copyright') raw[isSpdxExpression(text) ? 'license' : 'licenseText'] = text
  }
  const info = cleanMetadata(readMetadata(raw))
  return Object.keys(info).length ? info : undefined
}
