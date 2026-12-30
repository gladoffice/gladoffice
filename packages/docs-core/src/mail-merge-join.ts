// SPDX-License-Identifier: Apache-2.0
// The copies of a mail merge (docs/spec/cli-merge.md) as one Word document of a section each,
// and the names of a file each.
import { MERGE_FIELD as PLACEHOLDER } from '@gladoffice/platform/text'
import { strFromU8, strToU8, zipSync } from 'fflate'
import { tagAttributes, withoutFallbacks } from '@gladoffice/ooxml-repair/opc'

/** the copies cannot be told apart in one document */
export class SharedBookmarkError extends Error {
  constructor(readonly bookmark: string) {
    super(`two records would share the bookmark ${bookmark}`)
  }
}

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

/** The blocks with a section end after them: in their last paragraph, as another one would start a
 * new page after a full one, such as a sheet of labels. */
function withSection(body: string, section: string): string {
  const last =
    /(?:<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*[^/])?>(?:(?!<w:p[ >/]|<\/w:p>)[^])*<\/w:p>)\s*$/
  const paragraph = last.exec(body)?.[0]
  if (!paragraph || paragraph.includes('<w:sectPr'))
    return `${body}<w:p><w:pPr>${section}</w:pPr></w:p>`
  const open = paragraph.replace(/^(<w:p(?:\s[^>]*?)?)\/>/, '$1></w:p>')
  const placed = /^<w:p\b[^>]*>\s*<w:pPr>/.test(open)
    ? open.replace(/<w:pPrChange\b|<\/w:pPr>/, (at) => section + at)
    : open.replace(
        /^<w:p\b[^>]*>(?:\s*<w:pPr\/>)?/,
        (at) => `${at.replace(/\s*<w:pPr\/>/, '')}<w:pPr>${section}</w:pPr>`,
      )
  return body.slice(0, body.length - paragraph.length) + placed
}

/**
 * One Word document from the merged copies, each record a section of its own that starts on
 * a new page (the template's own section properties close each one). The first copy's
 * package carries the rest; bookmarks are renamed per copy and paragraph ids dropped, so
 * nothing repeats; drawing ids are renumbered by the save's Office repair.
 */
export function joinCopies(copies: readonly Record<string, Uint8Array>[]): Uint8Array {
  const parts = { ...copies[0]! }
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
  const bodies = copies.map((files, i) => {
    if (!i) return BODY.exec(xml)?.[1] ?? ''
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
    .map((body, i) => (i < content.length - 1 ? withSection(body, section) : body))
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
      throw new SharedBookmarkError(name || id)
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
