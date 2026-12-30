// SPDX-License-Identifier: Apache-2.0
// Office compatibility repair (docs/spec/architecture.md, Office compatibility on save):
// the last step of every docx, xlsx and pptx save. Fixes only what makes Word, Excel or
// PowerPoint refuse a file or offer to repair it; a part that is already conformant comes
// back untouched, so the pure functions return only the parts they changed.
import {
  cutCellTexts,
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
import { assertOfficeZip } from './office-zip'
import { SIGNATURE_PART } from './has-signature'
import { entryTimes, zipDirectory, type Entry } from './zip'
import { parse, serialize, type El } from './xml'
import { decompressionStream, streamBytes } from '@gladoffice/zip-gate'
import {
  browserConvertPicture,
  convertPictures,
  CONVERTED_PICTURE,
  type ConvertPicture,
} from './pictures'

export {
  browserConvertPicture,
  pictureFit,
  pictureFormat,
  type ConvertPicture,
  type PixelSize,
} from './pictures'
export { documentAsTemplate, dropMacros, templateAsDocument } from './macros'
export { hasMacros } from './has-macros'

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

function repair(kind: Kind, parts: Parts, textCut?: () => void): Parts {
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
  let cut = false
  for (const [name, { head, root, source, restore }] of trees) {
    if (kind === 'docx') {
      wordDrawings(root, nextId)
      wordTables(root)
      preserveSpaces(root)
    } else if (kind === 'pptx') shapeIds(root, 'p')
    else if (name.startsWith('xl/drawings/')) shapeIds(root, 'xdr')
    else {
      cut = cutCellTexts(root) || cut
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
  if (cut) textCut?.()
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
  /** The original Office input copied into this output. Null for wholly generated packages. */
  input?: Uint8Array | null
  /** decodes WebP and AVIF pictures (pictures.ts); default the browser's, null for none */
  convertPicture?: ConvertPicture | null
  /**
   * inflates the large XML parts: default the platform's own zlib (`DecompressionStream`,
   * several times fflate's speed in a browser on a 190 MiB worksheet), null for fflate
   */
  inflate?: Inflate | null
  /** called when a cell's text was over Excel's 32,767 characters and is cut */
  textCut?: () => void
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
 * WebP and AVIF pictures become PNG or JPEG when a decoder is at hand. A digital signature is
 * dropped: it is over the content before the edit, so Office would call it broken.
 * Original Office bytes pass the input gate before repair.
 */
export async function repairPackage(
  bytes: Uint8Array,
  kind: Kind,
  options: RepairOptions = {},
): Promise<Uint8Array> {
  const input = options.input === undefined ? bytes : options.input
  if (input) await assertOfficeZip(input, kind)
  const { unzipSync, zipSync } = await import('fflate')
  let xml: Record<string, Uint8Array>
  const names: string[] = []
  let signed = false
  const inflate = options.inflate === undefined ? nativeInflate() : options.inflate
  const directory = inflate ? zipDirectory(bytes) : new Map<string, Entry>()
  const large: Entry[] = []
  try {
    xml = unzipSync(bytes, {
      filter: (f) => {
        // the package rules drop the relationship and content types of a part that is gone
        if (SIGNATURE_PART.test(f.name)) {
          signed = true
          return false
        }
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
  const changed = repair(kind, parts, options.textCut)
  if (!signed && Object.keys(changed).length === 0 && written.size === 0) return bytes
  const manifest = '[Content_Types].xml'
  if (changed[manifest] && !parts[manifest]) names.unshift(manifest)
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
