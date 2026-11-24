// SPDX-License-Identifier: Apache-2.0
// Office compatibility repair (docs/spec/architecture.md, Office compatibility on save):
// the last step of every docx, xlsx and pptx save. Fixes only what makes Word, Excel or
// PowerPoint refuse a file or offer to repair it; a part that is already conformant comes
// back untouched, so the pure functions return only the parts they changed.
import {
  idAllocator,
  ids,
  orderAll,
  preserveSpaces,
  shapeIds,
  wordDrawings,
  wordTables,
} from './rules'
import { fileFormulas } from './formulas'
import { repairPackageParts, type Kind } from './package'
import { parse, serialize, type El } from './xml'
import { decompressionStream, streamBytes } from '@gladoffice/zip-gate'
import {
  browserConvertPicture,
  convertPictures,
  CONVERTED_PICTURE,
  type ConvertPicture,
} from './pictures'

export { browserConvertPicture, pictureFormat, type ConvertPicture } from './pictures'

/** part name -> bytes; a binary part may be an empty array (only its name is used) */
export type Parts = Record<string, Uint8Array>

const PARTS: Record<Kind, RegExp> = {
  docx: /^word\/(document|header\d*|footer\d*|footnotes|endnotes|comments|numbering|styles|glossary\/document)\.xml$/,
  pptx: /^ppt\/(slides|slideLayouts|slideMasters|notesSlides|notesMasters)\/[^/]+\.xml$/,
  xlsx: /^xl\/(worksheets\/[^/]+|drawings\/[^/]+|sharedStrings|workbook)\.xml$/,
}

export const repairDocx = (parts: Parts): Parts => repair('docx', parts)
export const repairXlsx = (parts: Parts): Parts => repair('xlsx', parts)
export const repairPptx = (parts: Parts): Parts => repair('pptx', parts)

function repair(kind: Kind, parts: Parts): Parts {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const text = new Map<string, string>()
  for (const [name, bytes] of Object.entries(parts)) {
    if (!/\.(xml|rels)$/i.test(name) || bytes.length === 0) continue
    // UTF-16 parts (rare) are left alone
    if (bytes[0] === 0xff || bytes[0] === 0xfe) continue
    try {
      text.set(name, decoder.decode(bytes))
    } catch {
      /* not UTF-8: leave it */
    }
  }
  const changed = new Set<string>()
  const trees = new Map<
    string,
    { head: string; root: El; source: string; restore?: ((out: string) => string) | undefined }
  >()
  for (const [name, full] of text) {
    if (!PARTS[kind].test(name)) continue
    const aside = name.startsWith('xl/worksheets/') ? setAsidePlainRows(full) : null
    const source = aside?.source ?? full
    const doc = parse(source)
    if (doc) trees.set(name, { ...doc, source, restore: aside?.restore })
  }
  // Word numbers drawings across the whole document
  const nextId = idAllocator([...trees.values()].flatMap((t) => ids(t.root, 'wp:docPr')))
  for (const [name, { head, root, source, restore }] of trees) {
    if (kind === 'docx') {
      wordDrawings(root, nextId)
      wordTables(root)
      preserveSpaces(root)
    } else if (kind === 'pptx') shapeIds(root, 'p')
    else if (name.startsWith('xl/drawings/')) shapeIds(root, 'xdr')
    else {
      preserveSpaces(root)
      fileFormulas(root)
    }
    orderAll(root)
    const out = head + serialize(root) + source.slice(source.lastIndexOf('>') + 1)
    if (out !== source) {
      text.set(name, restore ? restore(out) : out)
      changed.add(name)
    }
  }
  for (const name of repairPackageParts(kind, new Set(Object.keys(parts)), text)) changed.add(name)
  const encoder = new TextEncoder()
  return Object.fromEntries([...changed].map((n) => [n, encoder.encode(text.get(n)!)]))
}

/**
 * Rows whose cells hold at most a plain `<v>` value: no rule can change them (their
 * children are only cells, in order, with no text, formula or drawing), so a run of them
 * is set aside as a comment before the token pass and put back after it. A CSV at
 * Excel's row limit is 190 MiB of such rows; parsing them cost seconds on every save.
 */
const PLAIN_ROW =
  /<row\b[^>]*\/>\s*|<row\b[^>]*(?<!\/)>(?:\s*(?:<c\b[^>]*\/>|<c\b[^>]*(?<!\/)>\s*(?:<v>[^<]*<\/v>\s*)?<\/c>))*\s*<\/row>\s*/y
const ASIDE = 'ooxml-repair-rows:'

function setAsidePlainRows(
  full: string,
): { source: string; restore: (out: string) => string } | null {
  if (full.includes(ASIDE)) return null
  const runs: string[] = []
  const pieces: string[] = []
  let copied = 0
  // one row per match: a pattern over a whole run overflows the regexp stack
  for (let from = full.indexOf('<row'); from >= 0;) {
    let end = from
    for (PLAIN_ROW.lastIndex = from; PLAIN_ROW.test(full);) end = PLAIN_ROW.lastIndex
    if (end === from) {
      from = full.indexOf('<row', from + 4)
      continue
    }
    pieces.push(full.slice(copied, from), `<!--${ASIDE}${runs.push(full.slice(from, end)) - 1}-->`)
    copied = end
    from = full.indexOf('<row', end)
  }
  if (!runs.length) return null
  pieces.push(full.slice(copied))
  const back = new RegExp(`<!--${ASIDE}(\\d+)-->`, 'g')
  return {
    source: pieces.join(''),
    restore: (out) => out.replace(back, (_, i: string) => runs[Number(i)]!),
  }
}

const REPAIR: Record<Kind, (parts: Parts) => Parts> = {
  docx: repairDocx,
  xlsx: repairXlsx,
  pptx: repairPptx,
}

/** The format a file name saves as, or null when it is not an Office Open XML package. */
export function officeKind(name: string): Kind | null {
  const ext = /\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
  if (/^do[ct][xm]$/.test(ext)) return 'docx'
  if (/^xl[st][xm]$/.test(ext)) return 'xlsx'
  if (/^p(o|p)[ts][xm]$/.test(ext)) return 'pptx'
  return null
}

/** Inflates a raw DEFLATE stream to the `size` bytes its zip entry declares. */
export type Inflate = (raw: Uint8Array, size: number) => Promise<Uint8Array>

/** What `repairPackage` may use beyond the package itself. */
export interface RepairOptions {
  /** decodes WebP and AVIF pictures (pictures.ts); default the browser's, null for none */
  convertPicture?: ConvertPicture | null
  /**
   * inflates the large XML parts: default the platform's own zlib (`DecompressionStream`,
   * several times fflate's speed in a browser on a 190 MiB worksheet), null for fflate
   */
  inflate?: Inflate | null
}

/** XML parts from this size are inflated by `RepairOptions.inflate`. */
const NATIVE_INFLATE_BYTES = 1024 * 1024

/** The platform's zlib through `DecompressionStream`, or null where there is none. */
function nativeInflate(): Inflate | null {
  if (typeof DecompressionStream !== 'function') return null
  return async (raw, size) => {
    const out = new Uint8Array(size)
    let at = 0
    const reader = streamBytes(raw).pipeThrough(decompressionStream('deflate-raw')).getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (at + value.length > size) {
        await reader.cancel()
        throw new Error('zip entry inflates past its declared size')
      }
      out.set(value, at)
      at += value.length
    }
    if (at !== size) throw new Error('zip entry inflates short of its declared size')
    return out
  }
}

/**
 * A whole package repaired: the same bytes when nothing needed a fix, else the package
 * rebuilt with the changed parts (every other part's content unchanged, entries in order).
 * WebP and AVIF pictures become PNG or JPEG when a decoder is at hand.
 * Bytes that are not a readable zip come back as they are.
 */
export async function repairPackage(
  bytes: Uint8Array,
  kind: Kind,
  options: RepairOptions = {},
): Promise<Uint8Array> {
  const { unzipSync, zipSync } = await import('fflate')
  let xml: Record<string, Uint8Array>
  const names: string[] = []
  const inflate = options.inflate === undefined ? nativeInflate() : options.inflate
  const directory = inflate ? zipDirectory(bytes) : new Map<string, Entry>()
  const large: Entry[] = []
  try {
    xml = unzipSync(bytes, {
      filter: (f) => {
        names.push(f.name)
        if (!/\.(xml|rels)$/i.test(f.name)) return false
        const entry = directory.get(f.name)
        if (f.originalSize < NATIVE_INFLATE_BYTES || entry?.size !== f.originalSize) return true
        large.push(entry)
        return false
      },
    })
    for (const entry of large)
      xml[entry.name] = await inflate!(entry.data, entry.size).catch(
        () => unzipSync(bytes, { filter: (f) => f.name === entry.name })[entry.name]!,
      )
  } catch {
    return bytes
  }
  const convert =
    options.convertPicture === undefined ? browserConvertPicture() : options.convertPicture
  let all: Record<string, Uint8Array> | undefined
  const written = new Set<string>()
  if (convert && names.some((n) => CONVERTED_PICTURE.test(n))) {
    all = unzipSync(bytes)
    for (const n of await convertPictures(names, all, convert)) written.add(n)
    for (const n of names) if (/\.(xml|rels)$/i.test(n)) xml[n] = all[n]!
  }
  const parts: Parts = {}
  for (const n of names) parts[n] = xml[n] ?? new Uint8Array(0)
  const changed = REPAIR[kind](parts)
  if (Object.keys(changed).length === 0 && written.size === 0) return bytes
  all ??= unzipSync(bytes)
  const times = entryTimes(bytes)
  const fallback = times.values().next().value ?? new Date(1980, 0, 1)
  const entries: Record<string, [Uint8Array, { level: 0 | 6; mtime: Date }]> = {}
  for (const n of names) {
    if (n.endsWith('/')) continue
    entries[n] = [
      changed[n] ?? all[n]!,
      { level: /\.(xml|rels|bin|vml)$/i.test(n) ? 6 : 0, mtime: times.get(n) ?? fallback },
    ]
  }
  return zipSync(entries)
}

/**
 * Each entry's modification time from the zip's central directory, so a rebuilt package
 * keeps them instead of taking the clock (two saves of the same content give the same
 * bytes).
 */
export function entryTimes(bytes: Uint8Array): Map<string, Date> {
  return new Map([...zipDirectory(bytes)].map(([name, entry]) => [name, entry.time]))
}

interface Entry {
  name: string
  time: Date
  /** the stored data of a DEFLATE entry with plain 32-bit sizes, else empty */
  data: Uint8Array
  /** its declared inflated size, -1 when `data` is empty */
  size: number
}

/**
 * The zip's central directory by name (the first entry of a name). Names are decoded as
 * fflate decodes them; a zip this cannot read gives none.
 */
function zipDirectory(bytes: Uint8Array): Map<string, Entry> {
  const found = new Map<string, Entry>()
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) return found
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const utf8 = new TextDecoder()
  const latin1 = new TextDecoder('latin1')
  for (let i = 0; i < count && at + 46 <= bytes.length; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) break
    const flags = view.getUint16(at + 8, true)
    const time = view.getUint16(at + 12, true)
    const date = view.getUint16(at + 14, true)
    const nameLength = view.getUint16(at + 28, true)
    const name = (flags & 0x800 ? utf8 : latin1).decode(
      bytes.subarray(at + 46, at + 46 + nameLength),
    )
    const when = new Date(
      (date >> 9) + 1980,
      ((date >> 5) & 15) - 1,
      date & 31,
      time >> 11,
      (time >> 5) & 63,
      (time & 31) * 2,
    )
    const method = view.getUint16(at + 10, true)
    const stored = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const local = view.getUint32(at + 42, true)
    let data: Uint8Array = new Uint8Array(0)
    // an encrypted or zip64 entry, or one whose local header is not where it says, is
    // left to fflate
    if (
      method === 8 &&
      !(flags & 1) &&
      stored !== 0xffffffff &&
      size !== 0xffffffff &&
      local + 30 <= bytes.length &&
      view.getUint32(local, true) === 0x04034b50
    ) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      if (start + stored <= bytes.length) data = bytes.subarray(start, start + stored)
    }
    if (!found.has(name))
      found.set(name, { name, time: when, data, size: data.length ? size : -1 })
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return found
}
