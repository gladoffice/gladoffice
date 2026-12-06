// SPDX-License-Identifier: Apache-2.0
// The headers, footers, notes and comments a save writes, against the file they came from
// (docs/spec/docs-source-roundtrip.md, Whole-document check). The editor reads a field in
// those parts as its text, so a part written anew freezes its fields: such a save refuses.
import {
  hfReferenceRId,
  hfReferenceTags,
  hfReferenceType,
  needsOoxmlNormalization,
  normalizeOoxmlXml,
  type HeaderFooter,
  PAGE_MARK,
  type ParsedDocFull,
  type SaveOptions,
} from '@gladoffice/docx-engine'
import {
  aroundParts,
  type AroundPart,
  attributes,
  characters,
  decode,
  type El,
  hfPageField,
  localName,
  mainPartName,
  parse,
  partText,
  relsPartOf,
  value,
  walk,
} from '@gladoffice/ooxml-repair/word-xml'
import { unzipSync } from 'fflate'
import { fieldRefusal } from './field-refusal'

interface Around {
  kind: AroundPart['kind']
  bytes: Uint8Array
  id: string
}

/** a package's parts around its Word body, as the reader loads it */
interface Package {
  parts: Map<string, Around>
  mainName: string
  /** the main part's XML */
  main: string
  /** false when its relationships cannot say which part is which */
  sure: boolean
  /** every XML part as the reader loads it, by name (for a package that is not `sure`) */
  all: () => Map<string, Uint8Array>
}

/** the parts whose Strict or odd prefixes make the reader normalize a package (zip-load.ts) */
const NORMALIZE_GATE = ['word/document.xml', 'word/_rels/document.xml.rels', '_rels/.rels']

const encoder = new TextEncoder()

function packageOf(bytes: Uint8Array): Package {
  const names = new Set<string>()
  const root = unzipSync(bytes, { filter: (f) => (names.add(f.name), f.name === '_rels/.rels') })[
    '_rels/.rels'
  ]
  const mainName =
    (root && mainPartName(partText(root), (p) => names.has(p))) ?? 'word/document.xml'
  const relsName = relsPartOf(mainName)
  const first = unzipSync(bytes, {
    filter: (f) => f.name === relsName || f.name === mainName || NORMALIZE_GATE.includes(f.name),
  })
  // the writer starts from the package as the reader loads it: a Strict package normalized
  // (units too: `6pt` becomes `120`); an untouched Strict package comes back as it was
  const normalize = NORMALIZE_GATE.some(
    (n) => first[n] && needsOoxmlNormalization(partText(first[n])),
  )
  const loaded = (own: Uint8Array) =>
    normalize && needsOoxmlNormalization(partText(own))
      ? encoder.encode(normalizeOoxmlXml(partText(own)))
      : own
  const rels = first[relsName] && partText(first[relsName])
  const around = rels ? aroundParts(mainName, rels) : []
  const relsRoot = rels ? parse(rels)?.root : undefined
  const ids = relsRoot ? walk(relsRoot).flatMap((el) => value(el, 'Id') ?? []) : []
  const targets = (around ?? []).map((a) => a.part)
  const main = first[mainName] ? partText(loaded(first[mainName])) : ''
  // a section's header or footer reference naming a relationship of another type: the reader
  // and the writer may take the part otherwise than the relationships say
  const kinds = new Map((around ?? []).map((a) => [a.id, a.kind]))
  const mistyped = [...references(main)].some(
    ([id, kind]) => ids.includes(id) && kinds.get(id) !== kind,
  )
  const sure =
    !!around &&
    !mistyped &&
    new Set(ids).size === ids.length &&
    new Set(targets).size === targets.length
  const wanted = new Set(targets)
  const found = unzipSync(bytes, { filter: (f) => wanted.has(f.name) })
  const parts = new Map<string, Around>()
  for (const { part, kind, id } of around ?? [])
    if (found[part]) parts.set(part, { kind, bytes: loaded(found[part]), id })
  const all = () => {
    const out = new Map<string, Uint8Array>()
    const every = unzipSync(bytes, { filter: (f) => /\.(xml|rels)$/i.test(f.name) })
    for (const [name, own] of Object.entries(every)) out.set(name, loaded(own))
    return out
  }
  return { parts, mainName, main, sure, all }
}

const TRANSITIONAL_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
/** the elements of field markup, by local name (any prefix, any namespace) */
const FIELD_ELEMENTS = new Set(['fldChar', 'fldSimple', 'instrText', 'delInstrText'])
/** the revisions a field may stand in: the writer keeps none of them */
const REVISIONS = new Set(['ins', 'del', 'moveFrom', 'moveTo'])
/** the placeholders the editor shows page numbers and counts by (docx-engine types.ts) */
const SENTINELS = /[]/

/** the elements whose text is a picture's or text box's, not its paragraph's */
const PICTURES = new Set(['drawing', 'pict', 'object'])

/** a paragraph holding a picture and no text of its own (the model's `lineOnly`) */
function pictureOnly(p: El): boolean {
  if (localName(p) !== 'p') return false
  let picture = false
  for (const el of walk(p)) {
    if (PICTURES.has(localName(el))) picture = true
    else if (localName(el) === 't' && characters(el).trim()) {
      let up = el.parent
      while (up && up !== p && !PICTURES.has(localName(up))) up = up.parent
      if (!up || up === p) return false
    }
  }
  return picture
}

const on = (flag: string | undefined) => flag === 'true' || flag === '1' || flag === 'on'

/** what a part holds of field markup (`heldFields`) */
type Held =
  | { kind: 'none' }
  /**
   * page numbers and counts: `pages` in order, `layout` each with its place among the part's
   * tables (`PAGE@1`: after one table; `PAGE@0t`: in the first)
   */
  | { kind: 'pages'; pages: string[]; layout: string[] }
  | { kind: 'other' }

const OTHER: Held = { kind: 'other' }

/**
 * what a part holds, read by the XML parser: no field markup; only page numbers or counts (a
 * header or footer whose every mark belongs to one complete, unlocked field outside any
 * revision, `PAGE` or `NUMPAGES` by `hfPageField`, in plain `w:` markup, or is a `w:pgNum`);
 * or else other fields, markup the parser cannot read, or text holding the editor's page
 * placeholders (`other`)
 */
function heldFields(part: Around): Held {
  const root = parse(partText(part.bytes))?.root
  if (!root) return OTHER
  const hf = part.kind === 'header' || part.kind === 'footer'
  // a placeholder in the text the writer would write as a field
  if (hf && SENTINELS.test(characters(root))) return OTHER
  const isMark = (el: El) => FIELD_ELEMENTS.has(localName(el)) || (hf && localName(el) === 'pgNum')
  const blocks: { all: El[]; at: string }[] = []
  // a field's place: among the part's tables and its paragraphs holding only a picture (the
  // writer keeps those where they were and writes the text paragraphs together); tables side
  // by side are one place, as the model holds their rows one after another
  let places = 0
  let inTable = false
  for (const kid of root.kids) {
    if (typeof kid === 'string') continue
    const table = localName(kid) === 'tbl'
    if (table && !inTable) places++
    inTable = table
    blocks.push({ all: walk(kid), at: table ? `${places - 1}t` : `${places}` })
    if (!table && pictureOnly(kid)) places++
  }
  const marks = blocks.flatMap((b) => b.all.filter(isMark))
  if (!marks.length) return { kind: 'none' }
  if (!hf) return OTHER
  for (const el of marks) {
    if (!el.open.startsWith('<w:') || el.scope.get('w') !== TRANSITIONAL_W) return OTHER
    if (localName(el) === 'delInstrText' || on(value(el, 'w:fldLock'))) return OTHER
    for (let up = el.parent; up; up = up.parent) if (REVISIONS.has(localName(up))) return OTHER
  }
  const pages: string[] = []
  const layout: string[] = []
  let state: 'out' | 'code' | 'result' = 'out'
  let instr = ''
  for (const { all, at } of blocks)
    for (const el of all) {
      const name = localName(el)
      // a revision anywhere in a field (its result too): the writer keeps none
      if (REVISIONS.has(name) && state !== 'out') return OTHER
      if (!isMark(el)) continue
      let page: string | null = null
      if (name === 'pgNum') {
        if (state !== 'out') return OTHER
        // the header reader shows it as a page number; the writer only keeps it
        pages.push('PAGE')
        layout.push(`PGNUM@${at}`)
      } else if (name === 'fldSimple') {
        const inside = walk(el).some((k) => k !== el && (isMark(k) || REVISIONS.has(localName(k))))
        if (state !== 'out' || inside || !(page = hfPageField(value(el, 'w:instr') ?? '')))
          return OTHER
        pages.push(page)
        layout.push(`${page}@${at}`)
      } else if (name === 'instrText') {
        if (state !== 'code') return OTHER
        instr += characters(el)
      } else {
        const type = value(el, 'w:fldCharType')
        if (type === 'begin' && state === 'out') [state, instr] = ['code', '']
        else if (type === 'separate' && state === 'code') state = 'result'
        else if (type === 'end' && state === 'result' && (page = hfPageField(instr))) {
          pages.push(page)
          layout.push(`${page}@${at}`)
          state = 'out'
        } else return OTHER
      }
    }
  return state === 'out' ? { kind: 'pages', pages, layout } : OTHER
}

/** the page numbers and counts in a text the editor holds (its marks, in order) */
const pageMarks = (text: string) =>
  [...text.matchAll(/[]/g)].map((m) => (m[0] === PAGE_MARK ? 'PAGE' : 'NUMPAGES'))

/**
 * a namespace as compared: Strict and Transitional alike (a Strict part kept by the writer
 * comes back as it was, one it writes comes back Transitional)
 */
const space = (uri: string) =>
  uri
    .replace(/^http:\/\/schemas\.openxmlformats\.org\/(.+)\/2006\/(.+)$/, 'ooxml:$1/$2')
    .replace(/^http:\/\/purl\.oclc\.org\/ooxml\/(.+)$/, 'ooxml:$1')

/** an element as XML: by namespace and local name, values decoded, attributes in any order */
function canonicalOf(root: El): string {
  const out: string[] = []
  const named = (el: El, qname: string, attribute: boolean) => {
    const i = qname.indexOf(':')
    const prefix = i < 0 ? (attribute ? null : '') : qname.slice(0, i)
    const uri = prefix === null ? '' : (el.scope.get(prefix) ?? prefix)
    return `${space(uri)}|${qname.slice(i + 1)}`
  }
  const visit = (el: El) => {
    const attrs = [...attributes(el.open)]
      .filter(([name]) => name !== 'xmlns' && !name.startsWith('xmlns:'))
      .map(([name, raw]) => `${named(el, name, true)}=${decode(raw)}`)
      .sort()
    out.push(`<${named(el, /^<([^\s/>]+)/.exec(el.open)![1]!, false)} ${attrs.join(' ')}>`)
    for (const kid of el.kids)
      if (typeof kid !== 'string') visit(kid)
      else out.push(kid.startsWith('<') ? kid : decode(kid))
    out.push('</>')
  }
  visit(root)
  return out.join('')
}

/** whether two parts are one: their bytes, or the same XML */
function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length === b.length && a.every((byte, i) => byte === b[i])) return true
  const x = parse(partText(a))?.root
  const y = parse(partText(b))?.root
  return !!x && !!y && canonicalOf(x) === canonicalOf(y)
}

/** each field of `entry` as XML with its result: its runs from begin to end, or the simple field */
function fieldSpans(entry: El): string[] {
  const spans: string[] = []
  let depth = 0
  let open = ''
  const visit = (el: El) => {
    const name = localName(el)
    if (name === 'fldSimple' || name === 'instrText' || name === 'delInstrText') {
      if (depth) open += canonicalOf(el)
      else spans.push(canonicalOf(el))
    } else if (name === 'r' || name === 'fldChar') {
      const inside = walk(el)
      const inField = depth > 0 || inside.some((k) => FIELD_ELEMENTS.has(localName(k)))
      for (const mark of inside.filter((k) => localName(k) === 'fldChar')) {
        const type = value(mark, 'w:fldCharType')
        if (type === 'begin') depth++
        else if (type === 'end') depth = Math.max(0, depth - 1)
      }
      if (inField) open += canonicalOf(el)
      if (depth === 0 && open) {
        spans.push(open)
        open = ''
      }
    } else for (const kid of el.kids) if (typeof kid !== 'string') visit(kid)
  }
  visit(entry)
  if (open) spans.push(open)
  return spans
}

/** the ids of the notes of `kind` in the order the main part refers to them */
function referenceOrder(main: string, kind: 'footnotes' | 'endnotes'): Map<string, number> {
  const out = new Map<string, number>()
  const tag = kind === 'footnotes' ? 'footnoteReference' : 'endnoteReference'
  for (const m of main.matchAll(
    new RegExp(`<[\\w.-]+:${tag}\\b(?:[^>"']|"[^"]*"|'[^']*')*>`, 'g'),
  )) {
    const id = attributes(m[0]).get('w:id')
    if (id !== undefined && !out.has(id)) out.set(id, out.size)
  }
  return out
}

/**
 * the entries of a notes or comments part holding fields, as compared: comments whole, by
 * id; notes' fields with their results, by id, or when `renumbered` in the order the body
 * refers to the notes (the writer renumbers notes when one is added or removed, and a part
 * may hold them in another order); null when the part does not parse
 */
function entryFields(part: Around, main: string, renumbered: boolean): string[] | null {
  const root = parse(partText(part.bytes))?.root
  if (!root) return null
  const notes = part.kind === 'footnotes' || part.kind === 'endnotes'
  const order = notes && renumbered ? referenceOrder(main, part.kind as 'footnotes') : null
  const out: [number | string, string][] = []
  for (const kid of root.kids) {
    if (typeof kid === 'string') continue
    const spans = fieldSpans(kid)
    if (!spans.length) continue
    const id = value(kid, 'w:id') ?? ''
    if (!notes) out.push([id, canonicalOf(kid)])
    else if (!order) out.push([id, spans.join('|')])
    else out.push([order.get(id) ?? `unreferenced ${id}`, spans.join('|')])
  }
  const key = ([at]: [number | string, string]) =>
    typeof at === 'number' ? String(at).padStart(12, '0') : at
  out.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
  return out.map(([at, xml]) => (order && typeof at === 'number' ? xml : `${at}:${xml}`))
}

/** whether `part` is `whole` with at most `missing` entries left out, in order */
function within(part: string[], whole: string[], missing: number): boolean {
  if (whole.length - part.length > missing) return false
  let at = 0
  for (const entry of whole) if (entry === part[at]) at++
  return at === part.length
}

/** the ids of a part's entries (notes, comments), as a set */
function entryIds(part: Around): string {
  const root = parse(partText(part.bytes))?.root
  if (!root) return ''
  const ids = root.kids.flatMap((k) => (typeof k === 'string' ? [] : [value(k, 'w:id') ?? '']))
  return ids.sort().join()
}

/**
 * the page marks of a header or footer model, each with its place among the part's tables as
 * the writer writes it (its text paragraphs together, a table kept where it was; patch.ts
 * headerFooterPartXml): a model without paragraphs places nothing (`@?`). With a page number
 * asked for and no mark of it, the first `#` of its text (not in a table) or a paragraph after
 * the text
 */
function hfLayout(hf: HeaderFooter): string[] {
  const texts: { text: string; open: boolean; at: string }[] = []
  if (!hf.paras) texts.push({ text: hf.text, open: true, at: '?' })
  else {
    let places = 0
    let inTable = false
    for (const p of hf.paras) {
      if (p.cells) {
        if (!inTable) places++
        inTable = true
        for (const cell of p.cells)
          for (const runs of cell.paras)
            for (const r of runs) texts.push({ text: r.text, open: false, at: `${places - 1}t` })
      } else {
        inTable = false
        for (const r of p.runs) texts.push({ text: r.text, open: true, at: `${places}` })
        if (p.lineOnly) places++
      }
    }
  }
  if (hf.pageNumber && !texts.some((t) => t.text.includes(PAGE_MARK))) {
    const at = texts.findIndex((t) => t.open && t.text.includes('#'))
    if (at >= 0) texts[at] = { ...texts[at]!, text: texts[at]!.text.replace('#', PAGE_MARK) }
    else {
      const last = texts.filter((t) => t.open).at(-1)
      texts.push({ text: PAGE_MARK, open: false, at: last?.at ?? '0' })
    }
  }
  return texts.flatMap((t) => pageMarks(t.text).map((mark) => `${mark}@${t.at}`))
}

/** a header written with only a watermark changed: the writer keeps its text (patch.ts) */
const WATERMARK_ONLY: HeaderFooter = { text: '' }

/**
 * the page marks each header and footer reference of every section should show after the
 * save: the model the save gives for it (found as the writer finds it, patch.ts
 * planHeaderFooter), else `null` for as the file had them; by the relationship id each
 * reference names (two references to one part must both hold: a first-page footer sharing
 * the default one's part); and in order the models of the parts the writer makes (no
 * reference yet)
 */
function intended(
  parsed: ParsedDocFull,
  options: SaveOptions,
): { byId: Map<string, Array<string[] | null>>; fresh: string[][] } {
  /** a section's reference (`section|kind|variant`) → the id it names and its expectation */
  const refs = new Map<string, { id: string; expect: string[] | null }>()
  const fresh: string[][] = []
  const sectPrOf = (xml: string | null | undefined) =>
    xml?.match(/<w:sectPr[^>]*\/>|<w:sectPr[\s\S]*?<\/w:sectPr>/)?.[0] ?? ''
  const sections = parsed.blocks
    .filter((b) => b.originalXml?.includes('<w:sectPr'))
    .map((b) => ({
      key: b.hidden ? 'trailing' : String(b.docxIndex),
      sectPr: sectPrOf(b.originalXml),
    }))
  for (const { key, sectPr } of sections)
    for (const kind of ['header', 'footer'] as const)
      for (const tag of hfReferenceTags(sectPr, kind)) {
        const type = hfReferenceType(tag)
        const variant = type === 'first' || type === 'even' ? type : `default ${type ?? ''}`
        const id = hfReferenceRId(tag)
        if (id) refs.set(`${key}|${kind}|${variant}`, { id, expect: null })
      }
  const place = (
    key: string,
    sectPr: string,
    kind: 'header' | 'footer',
    variant: 'default' | 'first' | 'even',
    hf: HeaderFooter | undefined,
  ) => {
    if (!hf) return
    const tags = hfReferenceTags(sectPr, kind)
    const tag =
      tags.find((r) => hfReferenceType(r) === variant) ??
      (variant === 'default'
        ? (tags.find((r) => hfReferenceType(r) === 'odd') ??
          tags.find((r) => hfReferenceType(r) === undefined))
        : undefined)
    const id = tag && hfReferenceRId(tag)
    if (id && parsed.hfParts?.[id]) {
      const type = hfReferenceType(tag)
      const own = type === 'first' || type === 'even' ? type : `default ${type ?? ''}`
      if (hf !== WATERMARK_ONLY) refs.set(`${key}|${kind}|${own}`, { id, expect: hfLayout(hf) })
    } else fresh.push(hfLayout(hf))
  }
  const trailing = sections.find((s) => s.key === 'trailing')?.sectPr ?? ''
  const header = options.header ?? (options.watermark !== undefined ? WATERMARK_ONLY : undefined)
  place('trailing', trailing, 'header', 'default', header)
  place('trailing', trailing, 'footer', 'default', options.footer)
  place('trailing', trailing, 'header', 'first', options.headerFirst)
  place('trailing', trailing, 'footer', 'first', options.footerFirst)
  place('trailing', trailing, 'header', 'even', options.headerEven)
  place('trailing', trailing, 'footer', 'even', options.footerEven)
  for (const edit of options.sectionHf ?? []) {
    const key = String(edit.lastBlockIndex)
    const sectPr = sections.find((s) => s.key === key)?.sectPr ?? ''
    place(key, sectPr, edit.kind, edit.variant ?? 'default', edit.hf)
  }
  const byId = new Map<string, Array<string[] | null>>()
  for (const { id, expect } of refs.values()) byId.set(id, [...(byId.get(id) ?? []), expect])
  return { byId, fresh }
}

/** the relationship ids the main part's header and footer references name, and their kind */
function references(main: string): Map<string, 'header' | 'footer'> {
  const out = new Map<string, 'header' | 'footer'>()
  for (const m of main.matchAll(
    /<[\w.-]+:(header|footer)Reference\b(?:[^>"']|"[^"]*"|'[^']*')*>/g,
  )) {
    const id = attributes(m[0]).get('r:id')
    if (id) out.set(id, m[1] as 'header' | 'footer')
  }
  return out
}

/** a layout as compared: without places when either side has none (`@?`) */
const compared = (layout: string[], placed: boolean) =>
  JSON.stringify(placed ? layout : layout.map((m) => m.replace(/@.*$/, '')))

const refuse = (check: string): never => {
  throw fieldRefusal(check)
}

/**
 * The headers, footers, notes and comments the writer wrote (`written`, before the Office
 * repair) over the file `parsed` was read from, for a save with `options`. A part of the file
 * holding field markup (a part the parser cannot read counts) must come out as it was (byte
 * for byte, or the same XML), and no part is made beside one of its kind holding fields
 * (unlinking). Exceptions: a header or footer holding only page numbers and counts (as the
 * header reader read them too) may be written anew with the page numbers and counts that
 * part's model holds, in order and in their places among its tables (a part the save does
 * not address: as the file had them); a part the writer makes must match a model given for
 * a reference not there yet, every such model's page numbers written, and be referenced.
 * Notes keep each field with its result (by the place of the note's reference); a comment
 * holding a field stays the same XML. A package whose relationships cannot say which part
 * is which (unreadable, an id twice, two relationships to one part) keeps every part holding
 * field markup as it was. Refuses with the ordinary refusal; a reader that keeps those
 * fields is Beta's strict writer.
 */
export function checkAroundParts(
  parsed: ParsedDocFull,
  written: Uint8Array,
  options: SaveOptions,
): void {
  const source = packageOf(parsed.internal.originalBytes)
  const output = packageOf(written)
  const refuseIn = (name: string) =>
    refuse(
      `document ${name}: a header, footer or note holding fields written anew (the editor shows them as text)`,
    )
  if (!source.sure || !output.sure) {
    const after = output.all()
    for (const [name, bytes] of source.all()) {
      const root = parse(partText(bytes))?.root
      const fields = !root || walk(root).some((el) => FIELD_ELEMENTS.has(localName(el)))
      if (name === source.mainName || !fields) continue
      const out = after.get(name)
      if (!out || !same(out, bytes)) refuseIn(name)
    }
    // a part made (a footer copied on unlinking) can hold a field frozen as its text
    const had = source.all()
    for (const name of after.keys())
      if (!had.has(name) && /\.xml$/i.test(name) && name !== output.mainName) refuseIn(name)
    return
  }
  const before = source.parts
  const after = output.parts
  const shown = (part: Around) => pageMarks(parsed.hfParts?.[part.id]?.text ?? '')
  const read = (part: Around): Held => {
    const held = heldFields(part)
    // the header reader read the same page numbers, or the part is not one it keeps
    return held.kind === 'pages' && JSON.stringify(shown(part)) !== JSON.stringify(held.pages)
      ? OTHER
      : held
  }
  const held = new Map([...before].map(([name, part]) => [name, read(part)]))
  const { byId, fresh } = intended(parsed, options)
  /** a header or footer written: its page layout, or null for anything else */
  const layoutOf = (out: Around) => {
    const now = heldFields(out)
    return now.kind === 'other' ? null : now.kind === 'pages' ? now.layout : []
  }
  const matches = (layout: string[] | null, expected: string[]) => {
    if (!layout) return false
    const placed = !expected.some((m) => m.endsWith('@?'))
    return compared(layout, placed) === compared(expected, placed)
  }
  for (const [name, part] of before) {
    const kept = held.get(name)!
    const out = after.get(name)
    if (out && same(out.bytes, part.bytes)) continue
    if (part.kind === 'header' || part.kind === 'footer') {
      if (kept.kind === 'none' && !out) continue
      const asFile = kept.kind === 'pages' ? kept.layout : []
      const layout = out && layoutOf(out)
      const expected = byId.get(part.id) ?? [null]
      if (kept.kind !== 'other' && expected.every((e) => matches(layout ?? null, e ?? asFile)))
        continue
      refuseIn(name)
    }
    if (kept.kind === 'none') continue
    // renumbered: a note added or removed, or a reference that names another note now
    const refs = (main: string) =>
      part.kind === 'footnotes' || part.kind === 'endnotes'
        ? [...referenceOrder(main, part.kind).keys()].join()
        : ''
    const renumbered =
      !!out && (entryIds(part) !== entryIds(out) || refs(source.main) !== refs(output.main))
    const was = entryFields(part, source.main, renumbered)
    const now = out && entryFields(out, output.main, renumbered)
    if (was && now && was.join('\n') === now.join('\n')) continue
    // notes whose references the editor deleted: their fields go with them, the others stay
    const deleted =
      part.kind === 'footnotes' || part.kind === 'endnotes'
        ? referenceOrder(source.main, part.kind).size - referenceOrder(output.main, part.kind).size
        : 0
    if (was && now && renumbered && within(now, was, Math.max(0, deleted))) continue
    // a comment the editor deleted takes its fields with it (every comment: the part goes);
    // every other comment stays
    if (part.kind === 'comments' && !out) continue
    if (part.kind === 'comments' && was && now && out) {
      const kept = new Set(entryIds(out).split(','))
      const left = was.filter((entry) => kept.has(entry.slice(0, entry.indexOf(':'))))
      if (left.join('\n') === now.join('\n')) continue
    }
    refuseIn(name)
  }
  // the parts holding fields, by kind: a part made as a copy of one (unlinking) shows the
  // same text with fewer fields (frozen); one of the same text holding its own live fields
  // (a page number showing the 1 a SECTION showed) is no copy
  const shownBy = (bytes: Uint8Array) => {
    const root = parse(partText(bytes))?.root
    if (!root) return null
    const shown = walk(root).filter((el) => localName(el) === 't')
    const fields = walk(root).filter((el) => /^(?:fldSimple|fldChar)$/.test(localName(el)))
    return {
      text: shown.map(characters).join('').replace(/\s/g, ''),
      fields: fields.filter(
        (el) => localName(el) === 'fldSimple' || value(el, 'w:fldCharType') === 'begin',
      ).length,
    }
  }
  const copied = new Map<string, Array<ReturnType<typeof shownBy>>>()
  for (const [name, part] of before)
    if (held.get(name)!.kind === 'other')
      copied.set(part.kind, [...(copied.get(part.kind) ?? []), shownBy(part.bytes)])
  const left = [...fresh]
  const referenced = references(output.main)
  for (const [name, part] of after) {
    if (before.has(name)) continue
    const sources = copied.get(part.kind)
    if (sources) {
      const own = shownBy(part.bytes)
      const copy = (s: ReturnType<typeof shownBy>) =>
        !s || !own || (s.text !== '' && s.text === own.text && own.fields < s.fields)
      if (sources.some(copy)) refuseIn(name)
    }
    if (part.kind !== 'header' && part.kind !== 'footer') continue
    // a part the writer made: as a model it was made from, and referenced (else it is lost)
    const layout = layoutOf(part)
    const at = left.findIndex((expected) => matches(layout, expected))
    if (at >= 0) left.splice(at, 1)
    else if (fresh.length || JSON.stringify(layout) !== '[]') refuseIn(name)
    if (layout?.length && !referenced.has(part.id)) refuseIn(name)
  }
  // a model holding page numbers that no part made (a table cell's page number dropped)
  if (left.some((expected) => expected.length))
    refuse('document: a header, footer or note page number not written')
}
