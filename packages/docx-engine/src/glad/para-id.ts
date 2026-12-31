// SPDX-License-Identifier: Apache-2.0
// Paragraph ids (docs/spec/gladdoc.md, Engine; docs/spec/agent-editors.md, Docs block ids): the
// paragraph the editor regenerates takes the w14:paraId of the paragraph it replaces, as long as
// no other paragraph of the saved body has that id, and a save gives every body paragraph
// without one a new id, as Word does.
import type JSZip from 'jszip'
import { loadSha256Hex } from './sha256-hex'

const PARA_ID = /^<w:p\b[^>]*?\sw14:paraId="([0-9A-Fa-f]{8})"/
const W14_URI = 'http://schemas.microsoft.com/office/word/2010/wordml'
const MC_URI = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const MARKUP = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<w:p(?=[\s>/])[^>]*>/g

const TABLE_TAG = /<\/?w:tbl(?=[\s>])[^>]*>/g

/** the w14:paraId of the first paragraph of an element's XML (inside an sdt or a table, too) */
export function paraIdOf(xml: string): string | undefined {
  const at = xml.search(/<w:p[\s>/]/)
  return at < 0 ? undefined : PARA_ID.exec(xml.slice(at))?.[1]
}

/**
 * A function that gives a regenerated paragraph (`<w:p>…`) or table the w14:paraId of the original
 * element `docxIndex`; ids of the paragraphs kept as they are, and ids given once, are not
 * given again.
 */
export function paraIdKeeper(
  documentXml: string,
  elements: readonly { start: number; end: number }[],
  finalBlocks: readonly { kind: string; docxIndex?: number }[],
): (xml: string, docxIndex: number | undefined) => string {
  const slice = (i: number) => {
    const el = elements[i]
    return el ? documentXml.slice(el.start, el.end) : ''
  }
  const used = new Set<string>()
  for (const fb of finalBlocks)
    if (fb.kind === 'original' && fb.docxIndex !== undefined)
      for (const m of slice(fb.docxIndex).matchAll(/\sw14:paraId="([0-9A-Fa-f]{8})"/g))
        used.add(m[1]!.toUpperCase())
  return (xml, docxIndex) => {
    // a table is named by its first paragraph, so a regenerated table keeps that one's id
    const at = xml.search(/<w:p[\s>/]/)
    if (docxIndex === undefined || at < 0 || !/^<w:(p|tbl|sdt)[\s>]/.test(xml)) return xml
    if (PARA_ID.test(xml.slice(at))) return xml
    const id = paraIdOf(slice(docxIndex))?.toUpperCase()
    if (!id || used.has(id)) return xml
    used.add(id)
    return `${xml.slice(0, at)}<w:p w14:paraId="${id}"${xml.slice(at + 4)}`
  }
}

/** Where the paragraph at `at` ends, or the outermost table that opens right before it. */
function endOfBlock(xml: string, at: number): number {
  const before = xml.slice(xml.lastIndexOf('</w:p>', at) + 1, at)
  let depth = 0
  for (const [tag] of before.matchAll(TABLE_TAG))
    depth = tag.startsWith('</') ? Math.max(depth - 1, 0) : depth + 1
  if (!depth) return xml.indexOf('</w:p>', at)
  const tables = new RegExp(TABLE_TAG)
  tables.lastIndex = at
  let tag: RegExpExecArray | null
  while (depth && (tag = tables.exec(xml))) depth += tag[0].startsWith('</') ? -1 : 1
  return tables.lastIndex || xml.length
}

/** the w14 and mc namespaces on the part's root, with w14 in mc:Ignorable (Word 2007 skips it) */
function declareW14(xml: string): string {
  return xml.replace(/<w:document\b[^>]*?(\/?)>/, (root, close: string) => {
    let attrs = root.slice('<w:document'.length, root.length - 1 - close.length)
    if (!/\sxmlns:w14=/.test(attrs)) attrs += ` xmlns:w14="${W14_URI}"`
    if (!/\sxmlns:mc=/.test(attrs)) attrs += ` xmlns:mc="${MC_URI}"`
    // either quote style: a second mc:Ignorable would make the root malformed
    const ignorable = /\smc:Ignorable\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(attrs)
    const listed = ignorable ? (ignorable[1] ?? ignorable[2] ?? '') : ''
    if (!ignorable) attrs += ' mc:Ignorable="w14"'
    else if (!listed.split(/\s+/).includes('w14'))
      attrs = attrs.replace(ignorable[0], ` mc:Ignorable="${`${listed} w14`.trim()}"`)
    return `<w:document${attrs}${close}>`
  })
}

/**
 * Every paragraph of a written body named, as after Word's first save. The ids of paragraphs
 * this save removed are not given again (an agent may still hold them), and Word wants an id
 * once in the whole file, so the headers' and footers' count too.
 */
export async function nameParagraphs(
  xml: string,
  original: string,
  zip: JSZip,
  hfParts: readonly { xml: string }[],
  comments: readonly { paraId?: string }[],
): Promise<string> {
  const stories = await Promise.all(
    zip.file(/^word\/(?:header|footer)\d*\.xml$/).map((file) => file.async('string')),
  )
  return assignParaIds(xml, [
    ...comments.flatMap((c) => (c.paraId ? [c.paraId] : [])),
    ...[original, ...stories, ...hfParts.map((p) => p.xml)].flatMap((part) =>
      [...part.matchAll(/\sw14:paraId="([0-9A-Fa-f]{8})"/g)].map((m) => m[1]!),
    ),
  ])
}

/**
 * Gives every paragraph of the main document part that has no w14:paraId, or one an earlier
 * paragraph already has, a new one: 8 upper-case hex
 * digits, above 0 and below 0x80000000, unique among the part's ids and `reserved` (the
 * comments', headers' and footers'). Each is derived from the paragraph's place and XML, so a save
 * is repeatable, and other text in the place of a deleted paragraph gets another id than an agent
 * may still hold for that one.
 */
export async function assignParaIds(
  documentXml: string,
  reserved: Iterable<string> = [],
): Promise<string> {
  const sha256Hex = await loadSha256Hex()
  const used = new Set<string>([...reserved].map((id) => id.toUpperCase()))
  for (const m of documentXml.matchAll(/\sw14:paraId="([0-9A-Fa-f]{8})"/g))
    used.add(m[1]!.toUpperCase())
  let n = 0
  let missing = 0
  const kept = new Set<string>()
  // comments, CDATA and processing instructions are left as they are
  const out = documentXml.replace(MARKUP, (tag, at: number) => {
    if (!tag.startsWith('<w:p')) return tag
    n++
    const own = /\sw14:paraId="([0-9A-Fa-f]{8})"/.exec(tag)
    // a second paragraph with an id already given (copied from the file or a raw block) gets
    // a new one: an id names one block
    if (own && !kept.has(own[1]!.toUpperCase())) {
      kept.add(own[1]!.toUpperCase())
      return tag
    }
    if (own) tag = tag.replace(own[0], '')
    else missing++
    // a table is known by its first paragraph, so all its words count there
    let seed = `${n}|${tag}|${documentXml.slice(at, endOfBlock(documentXml, at))}`
    let id: string
    do {
      seed = sha256Hex(new TextEncoder().encode(seed))
      id = (parseInt(seed.slice(0, 8), 16) & 0x7fffffff).toString(16).toUpperCase().padStart(8, '0')
    } while (id === '00000000' || used.has(id))
    used.add(id)
    return `<w:p w14:paraId="${id}"${tag.slice(4)}`
  })
  return missing ? declareW14(out) : out
}
