// SPDX-License-Identifier: Apache-2.0
// Mail merge over records (docs/spec/cli-merge.md): repeating table rows over an array
// field, one Word document of a section per record, and the file names of --split.
import { strToU8, unzipSync, zipSync } from 'fflate'
import { escapeMarkup } from '@gladoffice/platform/escape'
import {
  aroundParts,
  bookmarkNames,
  mainPartName,
  parse,
  partText,
  relsPartOf,
  serialize,
  touch,
  value,
  walk,
  type El,
} from '@gladoffice/ooxml-repair/word-xml'
import { CliError, EXIT } from '../result'

/** a record's array fields by their dotted key (`items`, `order.lines`) */
export type Arrays = Map<string, unknown[]>

/** the array a placeholder key reads from, and the field path inside its entries */
export function arrayField(key: string, arrays: Arrays): { array: string; field: string } | null {
  const parts = key.split('.')
  for (let n = parts.length; n > 0; n--) {
    const array = parts.slice(0, n).join('.')
    if (arrays.has(array)) return { array, field: parts.slice(n).join('.') }
  }
  return null
}

/** an entry's field as text: a scalar entry is itself; an object's field by its dotted path */
function entryText(entry: unknown, field: string): string {
  let v: unknown = entry
  for (const part of field ? field.split('.') : []) {
    v = v !== null && typeof v === 'object' ? (v as Record<string, unknown>)[part] : undefined
  }
  if (v === null || v === undefined || typeof v === 'object') return ''
  return String(v).replace(/\0/g, '')
}

const PLACEHOLDER = /\{\{\s*([\w.-]+)\s*\}\}/g
const ROW = /<tr\b[^>]*>[\s\S]*?<\/tr>/g

/**
 * A table's HTML with every row that names an array field (`{{items.name}}`) repeated once
 * per entry of the longest array it names, each copy filled from its entry; an empty array
 * removes the row. Other placeholders are left for the ordinary fill.
 */
export function expandRows(html: string, arrays: Arrays): string {
  if (!arrays.size) return html
  return html.replace(ROW, (row) => {
    const named = [...row.matchAll(PLACEHOLDER)]
      .map((m) => arrayField(m[1]!, arrays)?.array)
      .filter((a): a is string => !!a)
    if (!named.length) return row
    const count = Math.max(...named.map((a) => arrays.get(a)!.length))
    return Array.from({ length: count }, (_, i) =>
      row.replace(PLACEHOLDER, (m, key: string) => {
        const at = arrayField(key, arrays)
        if (!at) return m
        return escapeMarkup(entryText(arrays.get(at.array)![i], at.field)).replace(/\n/g, '<br>')
      }),
    ).join('')
  })
}

/** whether a table's text names an array field */
export const namesArray = (text: string, arrays: Arrays): boolean =>
  arrays.size > 0 && [...text.matchAll(PLACEHOLDER)].some((m) => !!arrayField(m[1]!, arrays))

/** a copy's main document part (by the package's relationship) and its body, parsed */
interface Copy {
  part: string
  xml: string
  body: El
}

function readCopy(bytes: Uint8Array): Copy {
  const names = new Set<string>()
  const rels = unzipSync(bytes, {
    filter: (f) => (names.add(f.name), f.name === '_rels/.rels'),
  })['_rels/.rels']
  // read as the Word reader reads them: UTF-16 by a byte order mark too
  const part = (rels && mainPartName(partText(rels), (p) => names.has(p))) ?? 'word/document.xml'
  const main = unzipSync(bytes, { filter: (f) => f.name === part })[part]
  const xml = main ? partText(main) : ''
  const root = parse(xml)?.root
  const body = root && walk(root).find((el) => el.name === 'w:body')
  if (!body) throw refuse(`a copy has no readable document body (${part})`, { part })
  return { part, xml, body }
}

/** a body's own section properties: its last element, after every block */
const bodySection = (body: El) => {
  const last = body.kids.filter((k): k is El => typeof k !== 'string').at(-1)
  return last?.name === 'w:sectPr' ? last : undefined
}

/** the markup of a body's blocks, its own section properties left out */
function blocksOf(body: El): string {
  const section = bodySection(body)
  return body.kids
    .filter((k) => k !== section)
    .map(serialize)
    .join('')
}

const refuse = (why: string, detail: Record<string, string>) =>
  new CliError(
    EXIT.usage,
    `${why}: records cannot be joined into one document without pointing at each other's`,
    detail,
    { reason: 'invalid_usage', suggestion: 'write one file per record with --split' },
  )

/**
 * One Word document from the merged copies, each record a section of its own that starts on
 * a new page (the template's own section properties close each one). The first copy's
 * package carries the rest; paragraph ids are dropped, so nothing repeats; drawing ids are
 * renumbered by the save's Office repair. A template with a bookmark (Word's caret bookmark
 * `_GoBack` aside), or with any field or bookmark in its headers, footers or notes (the parts
 * its relationships name so, whatever they are called), is refused: a record's
 * cross-reference, link or formula would name another record's bookmark, a shared footer
 * the first record's (docs/spec/cli-merge.md).
 */
export function joinDocx(copies: readonly Uint8Array[]): Uint8Array {
  // one record joins nothing: its bookmarks and fields name only its own
  if (copies.length === 1) return copies[0]!
  const read = copies.map(readCopy)
  const first = read[0]!
  const bookmark = bookmarkNames(first.body)[0]
  if (bookmark !== undefined)
    throw refuse(`the template has the bookmark ${bookmark}`, { bookmark })
  const relsPart = relsPartOf(first.part)
  const rels = unzipSync(copies[0]!, { filter: (f) => f.name === relsPart })[relsPart]
  const found = rels ? aroundParts(first.part, partText(rels)) : []
  // relationships that do not parse: its headers and footers cannot be told
  if (!found)
    throw refuse(`the template's relationships cannot be read (${relsPart})`, { part: relsPart })
  const names = new Set(found.map((a) => a.part))
  const around = unzipSync(copies[0]!, { filter: (f) => names.has(f.name) })
  for (const [name, bytes] of Object.entries(around)) {
    const root = parse(partText(bytes))?.root
    // any field markup (a code of no field too) or bookmark there, the caret bookmark too; a
    // part that does not parse counts
    const marked =
      !root ||
      walk(root).some(
        (el) =>
          el.name === 'w:bookmarkStart' ||
          el.name === 'w:fldChar' ||
          el.name === 'w:fldSimple' ||
          el.name === 'w:instrText',
      )
    if (marked)
      throw refuse(
        `the template has a field or bookmark in its headers, footers or notes (${name})`,
        {
          part: name,
        },
      )
  }
  read.forEach((c, copy) => copy > 0 && ownIds(c.body))
  const own = bodySection(first.body)
  const section = own ? serialize(own) : '<w:sectPr/>'
  const joined = read
    .map(
      (c, i) =>
        blocksOf(c.body) + (i < read.length - 1 ? `<w:p><w:pPr>${section}</w:pPr></w:p>` : ''),
    )
    .join('')
  const body = first.body
  const inner = [body.s + body.open.length, body.e - body.close.length] as const
  const parts = unzipSync(copies[0]!)
  // written as UTF-8, its declaration saying so (a UTF-16 part's too)
  const head = first.xml
    .slice(0, inner[0])
    .replace(/^(<\?xml[^>]*?encoding\s*=\s*)(["'])utf-16(?:le|be)?\2/i, '$1$2UTF-8$2')
  parts[first.part] = strToU8(head + joined + section + first.xml.slice(inner[1]))
  return zipSync(parts)
}

/** a later copy made its own: its caret bookmark (`_GoBack`) and its paragraph ids dropped */
function ownIds(body: El): void {
  const all = walk(body)
  // an id as a number when it is one (`01` and `1` are one id)
  const id = (el: El) => {
    const v = value(el, 'w:id') ?? ''
    return /^\s*[+-]?\d+\s*$/.test(v) ? String(Number(v)) : v
  }
  const caret = new Set(
    all.filter((el) => el.name === 'w:bookmarkStart' && value(el, 'w:name') === '_GoBack').map(id),
  )
  for (const el of all) {
    const marker = el.name === 'w:bookmarkStart' || el.name === 'w:bookmarkEnd'
    if (marker && caret.has(id(el)) && el.parent) {
      el.parent.kids.splice(el.parent.kids.indexOf(el), 1)
      touch(el.parent)
    } else if (/\sw14:(?:paraId|textId)\s*=/.test(el.open)) {
      el.open = el.open.replace(/\sw14:(?:paraId|textId)\s*=\s*(["'])[^"']*\1/g, '')
      touch(el)
    }
  }
}

/**
 * The file of record `n` (1-based) for --split: `{n}` in the name is the number, `{{key}}`
 * a field of the record (made safe for a file name); a name with neither gets `-<n>`
 * before its extension.
 */
export function splitName(pattern: string, n: number, field: (key: string) => string): string {
  const named = /\{n\}|\{\{\s*[\w.-]+\s*\}\}/.test(pattern)
  if (!named) return pattern.replace(/(\.[^./\\]+)?$/, (ext) => `-${n}${ext}`)
  return pattern.replace(/\{n\}/g, String(n)).replace(
    PLACEHOLDER,
    (_m, key: string) =>
      field(key)
        // eslint-disable-next-line no-control-regex -- control characters are not allowed in file names
        .replace(/[\\/:*?"<>|\0-\x1f]+/g, '-')
        .trim() || String(n),
  )
}
