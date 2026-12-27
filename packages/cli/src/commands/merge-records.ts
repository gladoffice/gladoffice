// SPDX-License-Identifier: Apache-2.0
// Mail merge over records (docs/spec/cli-merge.md): repeating table rows over an array
// field, one Word document of a section per record, and the file names of --split.
import { MERGE_FIELD as PLACEHOLDER } from '@gladoffice/platform/text'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { tagAttributes, withoutFallbacks } from '@gladoffice/ooxml-repair/opc'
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

const ROW = /<tr\b[^>]*>[\s\S]*?<\/tr>/g

/**
 * A table's HTML with every row that names an array field (`{{items.name}}`) repeated once
 * per entry of the longest array it names, each copy filled from its entry; an empty array
 * removes the row. Fill scalar fields in the same pass so entry text stays literal.
 */
export function expandRows(
  html: string,
  arrays: Arrays,
  scalar: (match: string, key: string) => string,
  expanded: Map<string, number>,
): string {
  return html.replace(ROW, (row) => {
    const named: string[] = []
    for (const [match, key] of row.matchAll(PLACEHOLDER)) {
      const field = arrayField(key!, arrays)
      if (!field) continue
      named.push(field.array)
      expanded.set(match, (expanded.get(match) ?? 0) + 1)
    }
    if (!named.length) return row.replace(PLACEHOLDER, scalar)
    const count = Math.max(...named.map((a) => arrays.get(a)!.length))
    return Array.from({ length: count }, (_, i) =>
      row.replace(PLACEHOLDER, (m, key: string) => {
        const at = arrayField(key, arrays)
        if (!at) return scalar(m, key)
        return escapeMarkup(entryText(arrays.get(at.array)![i], at.field)).replace(/\n/g, '<br>')
      }),
    ).join('')
  })
}

/** whether a table's text names an array field */
export const namesArray = (text: string, arrays: Arrays): boolean =>
  arrays.size > 0 && [...text.matchAll(PLACEHOLDER)].some((m) => !!arrayField(m[1]!, arrays))

const BODY = /<w:body>([\s\S]*)<\/w:body>/

/** a body's blocks and its own section properties, which follow its last block */
function splitSection(body: string): [content: string, section: string] {
  const ends = ['</w:p>', '</w:tbl>', '</w:sdt>'].map((tag) => {
    const at = body.lastIndexOf(tag)
    return at < 0 ? 0 : at + tag.length
  })
  const at = Math.max(...ends)
  const tail = body.slice(at)
  return tail.includes('<w:sectPr') ? [body.slice(0, at), tail.trim()] : [body, '']
}

/**
 * One Word document from the merged copies, each record a section of its own that starts on
 * a new page (the template's own section properties close each one). The first copy's
 * package carries the rest; bookmarks are renamed per copy and paragraph ids dropped, so
 * nothing repeats; drawing ids are renumbered by the save's Office repair.
 */
export function joinDocx(copies: readonly Uint8Array[]): Uint8Array {
  const parts = unzipSync(copies[0]!)
  const xml = strFromU8(parts['word/document.xml']!)
  const extras = Object.keys(parts).filter((path) =>
    /^word\/(?:footnotes|endnotes|comments(?:Extended|Ids|Extensible)?)\.xml$/.test(path),
  )
  const additions = new Map(extras.map((path) => [path, [] as string[]]))
  const used = new Set<number>()
  const decimal =
    /(<w:(?:footnote|endnote|comment)(?:Reference|RangeStart|RangeEnd)?\b[^>]*?\bw:id=["']|<w:id\b[^>]*?\bw:val=["'])(-?\d+)/g
  const hex = /(\b(?:w14|w15|w16cid|w16cex):(?:paraId(?:Parent)?|durableId)=["'])([\da-f]+)/gi
  for (const source of [xml, ...extras.map((path) => strFromU8(parts[path]!))]) {
    for (const m of source.matchAll(decimal)) used.add(Number(m[2]))
    for (const m of source.matchAll(hex)) used.add(parseInt(m[2]!, 16))
  }
  let next = 1
  const bodies = copies.map((bytes, i) => {
    if (!i) return BODY.exec(xml)?.[1] ?? ''
    const files = unzipSync(bytes)
    const ids = new Map<string, string>()
    function replace(head: string, id: string, base: number) {
      const key = base + ':' + id.toUpperCase()
      if (!ids.has(key)) {
        while (used.has(next)) next++
        ids.set(
          key,
          (next++)
            .toString(base)
            .toUpperCase()
            .padStart(base === 16 ? 8 : 1, '0'),
        )
      }
      return head + ids.get(key)
    }
    const remap = (text: string) =>
      text
        .replace(decimal, (_, head, id) => replace(head, id, 10))
        .replace(hex, (_, head, id) => replace(head, id, 16))
    for (const path of extras) {
      const source = strFromU8(files[path]!)
      const entries = /<[\w:]+\b[^>]*>([\s\S]*)<\//.exec(source)?.[1] ?? ''
      // Word keeps one separator and continuation separator for the whole document.
      const content = entries.replace(
        /<w:(footnote|endnote)\b[^>]*\bw:type=["'](?:separator|continuationSeparator|continuationNotice)["'][^>]*?(?:\/>|>[\s\S]*?<\/w:\1>)/g,
        '',
      )
      additions.get(path)!.push(remap(content))
    }
    return remap(ownIds(BODY.exec(strFromU8(files['word/document.xml']!))?.[1] ?? '', i))
  })
  for (const [path, entries] of additions) {
    const original = strFromU8(parts[path]!)
    const end = original.lastIndexOf('</')
    parts[path] = strToU8(original.slice(0, end) + entries.join('') + original.slice(end))
  }
  // a template section that runs on (continuous, next column) would not start the next
  // record on a new page; no type is Word's next page
  const section = (splitSection(bodies[0]!)[1] || '<w:sectPr/>').replace(
    /<w:type\b[^>]*w:val=["'](?:continuous|nextColumn)["'][^>]*\/>/,
    '',
  )
  const content = bodies.map((body) => splitSection(body)[0])
  const joined = content
    .map((body, i) =>
      i < content.length - 1 ? `${body}<w:p><w:pPr>${section}</w:pPr></w:p>` : body,
    )
    .join('')
  sharedBookmark(joined)
  parts['word/document.xml'] = strToU8(
    xml.replace(BODY, () => `<w:body>${joined}${section}</w:body>`),
  )
  return zipSync(parts)
}

/**
 * Refuses a joined body where two bookmarks share a name or an id (a record's text that
 * already named another record's bookmark): a cross-reference could not tell the records
 * apart. Word's `_GoBack` (its last edit place, hidden) is kept per record by name.
 */
function sharedBookmark(body: string): void {
  const names = new Set<string>()
  const ids = new Set<string>()
  const starts = /<w:bookmarkStart\b(?:[^>"']|"[^"]*"|'[^']*')*>/g
  for (const [tag] of withoutFallbacks(body).matchAll(starts)) {
    const attributes = tagAttributes(tag)
    const name = attributes.get('w:name') ?? ''
    const id = attributes.get('w:id') ?? ''
    if ((name !== '_GoBack' && names.has(name)) || ids.has(id))
      throw new CliError(
        EXIT.conversion,
        `merge: two records would share the bookmark ${name || id}; use --split to write one file per record`,
      )
    names.add(name)
    ids.add(id)
  }
}

/** a later copy's bookmark ids and names made its own, its paragraph ids dropped */
function ownIds(body: string, copy: number): string {
  return body
    .replace(
      /(<w:bookmark(?:Start|End)\b[^>]*\bw:id=")(\d+)"/g,
      (_m, head: string, id: string) => `${head}${Number(id) + copy * 100000}"`,
    )
    .replace(/(<w:bookmarkStart\b[^>]*\bw:name=")([^"]*)"/g, (m, head: string, name: string) =>
      name === '_GoBack' ? m : `${head}${name}_${copy + 1}"`,
    )
    .replace(/\sw14:(?:paraId|textId)="[^"]*"/g, '')
}

/**
 * The file of record `n` (1-based) for --split: `{n}` in the name is the number, `{{key}}`
 * a field of the record (made safe for a file name); a name with neither gets `-<n>`
 * before its extension.
 */
export function splitName(pattern: string, n: number, field: (key: string) => string): string {
  const named = pattern.includes('{n}') || pattern.search(PLACEHOLDER) >= 0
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
