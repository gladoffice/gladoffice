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
  for (let from = full.indexOf('<row'); from >= 0; ) {
    let end = from
    for (PLAIN_ROW.lastIndex = from; PLAIN_ROW.test(full); ) end = PLAIN_ROW.lastIndex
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

/** What `repairPackage` may use beyond the package itself. */
export interface RepairOptions {
  /** decodes WebP and AVIF pictures (pictures.ts); default the browser's, null for none */
  convertPicture?: ConvertPicture | null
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
  try {
    xml = unzipSync(bytes, {
      filter: (f) => {
        names.push(f.name)
        return /\.(xml|rels)$/i.test(f.name)
      },
    })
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
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {}
  for (const n of names) {
    if (n.endsWith('/')) continue
    entries[n] = [changed[n] ?? all[n]!, { level: /\.(xml|rels|bin|vml)$/i.test(n) ? 6 : 0 }]
  }
  return zipSync(entries)
}
