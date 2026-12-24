// SPDX-License-Identifier: Apache-2.0
// The fields the editor does not model, counted before and after a save
// (docs/spec/docs-source-roundtrip.md, Every field written once). The writer is not changed:
// the check only reads, and a save that would write fewer of them in a part, or more in the body
// than the document gained, refuses.
import {
  convertibleHyperlink,
  decodeEntities as decode,
  LINK_FIELD_RE,
  onlyXeFields,
  PLUGIN_CITATION_FIELD_RE,
  SIMPLE_INLINE_FIELD_RE,
} from '@gladoffice/docx-engine'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { sameBytes } from '@gladoffice/platform/same-bytes'
import { strFromU8, unzipSync } from 'fflate'
import type { PmNode } from '../convert'
import { keptRun } from './run-kept'
import { fieldRefusal } from './field-refusal'

/** the fields the readers of the body and the notes turn into something the editor shows and the
 * writer remakes; a body paragraph's others the engine names (`onlyXeFields`) */
const MODELED = /^(?:XE|REF|STYLEREF|EQ|TOC)\b/i
/** the header and footer reader keeps page numbers and running heads; any other field is text */
const HF_MODELED = /^(?:PAGE|NUMPAGES|STYLEREF|DATE|TIME)\b/i

/** a field's markup, and the tracked deletions, which one with a part of its result in one tells */
const MARK =
  /<(?:[\w.-]+:)?del\b(?:[^>"']|"[^"]*"|'[^']*')*(?<!\/)>|<(?:[\w.-]+:)?instrText\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w.-]+:)?instrText>)|<(\/?)(?:[\w.-]+:)?(fldChar|fldSimple)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g

const attr = (attrs: string, name: string) =>
  new RegExp(`(?:^|\\s)(?:[\\w.-]+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs)

const valueOf = (attrs: string, name: string) => {
  const m = attr(attrs, name)
  return m ? decode(m[1] ?? m[2] ?? '') : undefined
}

/** where a field stands: the body, a header or footer, or another part (notes, comments); 'all'
 * counts every field by its code */
export type FieldPlace = 'body' | 'hf' | 'other' | 'all'

const BEGIN = '<w:fldChar w:fldCharType="begin"/>'
const SEPARATE = '<w:fldChar w:fldCharType="separate"/>'
const END = '<w:fldChar w:fldCharType="end"/>'

interface Open {
  simple: boolean
  code: boolean
  instr: string
  locked: boolean
  /** its field markup as the engine reads it, whatever the file's prefix */
  xml: string
  /** the keys of the fields ended inside it */
  inner: string[]
}

/**
 * What a field counts as: null for one the editor models (never a locked one); a link the
 * reader folds into a link as its target, so a `w:hyperlink` to it written instead counts too.
 */
function keyOf(f: Open, place: FieldPlace): string | null {
  const instr = codeKey(decode(f.instr))
  if (!instr) return null
  if (place === 'all') return instr
  if (f.locked) return `locked ${instr}`
  if (place === 'hf') return HF_MODELED.test(instr) ? null : instr
  const link = convertibleHyperlink(instr)
  if (link) return `HYPERLINK "${link.href}"`
  const modeled =
    MODELED.test(instr) ||
    SIMPLE_INLINE_FIELD_RE.test(instr) ||
    PLUGIN_CITATION_FIELD_RE.test(instr) ||
    (place === 'body' && (LINK_FIELD_RE.test(instr) || onlyXeFields(f.xml)))
  return modeled ? null : instr
}

/**
 * The fields of a part the editor does not model, by `keyOf`; a field inside one it models
 * (a table of contents' page references) goes with that one.
 */
export function unmodeledFields(xml: string, place: FieldPlace = 'body'): string[] {
  const out: string[] = []
  const stack: Open[] = []
  // each field's key once, when it ends: the fields inside it go up with it, or with it go
  const done = (f: Open, up: Open | undefined) => {
    f.xml += f.simple ? '</w:fldSimple>' : (f.code ? SEPARATE : '') + END
    if (up) up.xml += f.xml
    const key = keyOf(f, place)
    if (key === null) return
    const to = up ? up.inner : out
    for (const inner of f.inner) to.push(inner)
    to.push(key)
  }
  const end = (at: number) => done(stack.splice(at, 1)[0]!, stack[at - 1])
  const innermost = (simple: boolean) => {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.simple === simple) return i
    return -1
  }
  MARK.lastIndex = 0
  for (let m = MARK.exec(xml); m; m = MARK.exec(xml)) {
    const [mark, text, close, name, attrs = ''] = m
    if (!name) {
      const top = stack.at(-1)
      if (/^<(?:[\w.-]+:)?del\b/.test(mark)) {
        if (top) top.xml += '<w:del>'
      } else if (top && !top.simple && top.code) {
        top.instr += text ?? ''
        top.xml += `<w:instrText>${text ?? ''}</w:instrText>`
      }
      continue
    }
    const locked = /^(?:true|1|on)$/.test(valueOf(attrs, 'fldLock') ?? '')
    if (name === 'fldSimple') {
      if (close) {
        const at = innermost(true)
        if (at >= 0) end(at)
        continue
      }
      const instr = valueOf(attrs, 'instr') ?? ''
      const open = `<w:fldSimple w:instr="${escapeMarkup(instr)}">`
      const f: Open = { simple: true, code: false, instr, locked, xml: open, inner: [] }
      if (attrs.trimEnd().endsWith('/')) done(f, stack.at(-1))
      else stack.push(f)
      continue
    }
    if (close) continue
    const type = valueOf(attrs, 'fldCharType')
    const at = innermost(false)
    if (type === 'begin')
      stack.push({ simple: false, code: true, instr: '', locked, xml: BEGIN, inner: [] })
    else if (type === 'separate' && at >= 0) {
      stack[at]!.code = false
      stack[at]!.xml += SEPARATE
    } else if (type === 'end' && at >= 0) end(at)
  }
  // a field the part never ends counts as one
  while (stack.length) end(stack.length - 1)
  return out
}

/** the links a part's `w:hyperlink` elements go to (its relationships `rels`), as `keyOf` */
function writtenLinks(xml: string, rels: string): string[] {
  const targets = new Map<string, string>()
  for (const [tag] of rels.matchAll(/<(?:[\w.-]+:)?Relationship\b[^>]*>/g))
    targets.set(valueOf(tag, 'Id') ?? '', valueOf(tag, 'Target') ?? '')
  return [...xml.matchAll(/<(?:[\w.-]+:)?hyperlink\b([^>]*)>/g)].flatMap(([, attrs]) => {
    // a link within the document (`HYPERLINK "#x"`) is written as `w:anchor="x"`
    const anchor = valueOf(attrs!, 'anchor')
    const target =
      targets.get(valueOf(attrs!, 'id') ?? '') ?? (anchor === undefined ? undefined : '')
    if (target === undefined) return []
    return [`HYPERLINK "${target}${anchor === undefined ? '' : `#${anchor}`}"`]
  })
}

function placeOf(part: string): FieldPlace {
  if (/(?:^|\/)(?:header|footer)[^/]*\.xml$/i.test(part)) return 'hf'
  return /(?:^|\/)(?:footnotes|endnotes|comments)[^/]*\.xml$/i.test(part) ? 'other' : 'body'
}

/** an instruction as it is compared: white space collapsed outside quotes only, as a quoted
 * target keeps its own */
const codeKey = (instr: string) =>
  instr.trim().replace(/("[^"]*")|\s+/g, (_, quoted?: string) => quoted ?? ' ')

/** the code without the merge fields in a rule, which stand in it as «Name» in the editor */
const ownCode = (instr: string) => codeKey(instr.replace(/«[^»]*»/g, ''))

/** the code of each field the body of an editor document holds: a field without a result is a node
 * of its own, one formatted in part is the runs with its id. `all`: those without an id too */
export function heldFields(node: PmNode, seen = new Set<unknown>(), all = false): string[] {
  const { instrField, linkBegin } = keptRun(node.attrs)
  const own = (node.marks ?? []).flatMap(({ type, attrs = {} }) => {
    if (!/^(?:instr|ref)Field$/.test(type) || seen.has(attrs.fieldId)) return []
    // a form field's box is its text: typed over, the field goes, as in Word
    if (!attrs.fieldId || attrs.beginXml) {
      if (!all) return []
    } else seen.add(attrs.fieldId)
    return [String(attrs.instr ?? `REF ${String(attrs.name)} \\h`)]
  })
  return [
    ...[...own, instrField ?? (all ? linkBegin : '') ?? ''].map(ownCode).filter(Boolean),
    ...(node.content ?? []).flatMap((child) => heldFields(child, seen, all)),
  ]
}

/** how many more fields of each code a document may be written with than it was read with; null:
 * any number. Plain data, as the save worker is sent it */
export type AddedFields = Map<string, number> | null

/** what `now` gained since `opened`: by paragraph, as each half of a result split with Enter is a
 * field; any number when it has more blocks, boxes or labels with fields of their own */
export function addedFields(now: PmNode, opened: PmNode): AddedFields {
  const byParagraph = (node: PmNode): string[] => {
    const kids = node.content ?? []
    return [
      ...heldFields({ ...node, content: kids.filter((k) => !k.content) }, new Set(), true),
      ...kids.flatMap((k) => (k.content ? byParagraph(k) : [])),
    ]
  }
  const own = (doc: PmNode) =>
    JSON.stringify(doc).split(/docProtected|mathTypeFieldXml|"instrField":"/).length
  if (own(now) > own(opened)) return null
  const gained = new Map<string, number>()
  for (const code of byParagraph(now)) gained.set(code, (gained.get(code) ?? 0) + 1)
  for (const code of byParagraph(opened)) gained.set(code, (gained.get(code) ?? 0) - 1)
  return gained
}

/** fields the document holds as a mark, a link or an equation, whose copies it does not count */
const NO_FIELD = /^(?:XE|TA|TC|TOC|EQ|HYPERLINK)\b/i

/** how many fields of each code the XML has, a tracked deletion's too */
function countCodes(xml: string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const field of unmodeledFields(xml.replaceAll('delInstrText', 'instrText'), 'all')) {
    const key = ownCode(field)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

const FIELD_MARKUP = ['fldChar', 'fldSimple', 'instrText']
const relsOf = (part: string) => part.replace(/([^/]*)$/, '_rels/$1.rels')

/**
 * Refuses `written` (the writer's bytes for a save of the file `source`, as opened) when a
 * part of it holds fewer of the fields the editor does not model than the file's part of
 * that name did, or the body fewer of the file's codes than the document `held` at the save, or
 * more of one than it `added` (asked only then: it reads the document as opened again).
 */
export function checkFields(
  source: Uint8Array,
  written: Uint8Array,
  held: string[],
  added?: () => AddedFields,
): void {
  // the writer's unchanged-file path returns the file as it was
  if (sameBytes(source, written)) return
  const before = unzipSync(source, { filter: (f) => /\.xml$/i.test(f.name) })
  const parts = new Map<string, string>()
  for (const [name, bytes] of Object.entries(before)) {
    const xml = strFromU8(bytes)
    if (FIELD_MARKUP.some((mark) => xml.includes(mark))) parts.set(name, xml)
  }
  if (!parts.size) return
  const wanted = new Set([...parts.keys()].flatMap((name) => [name, relsOf(name)]))
  const after = unzipSync(written, { filter: (f) => wanted.has(f.name) })
  const text = (name: string) => (after[name] ? strFromU8(after[name]) : '')
  for (const [name, xml] of parts) {
    const out = text(name)
    if (out === xml) continue
    if (/^word\/document\d*\.xml$/i.test(name)) {
      const had = countCodes(xml)
      const has = countCodes(out)
      let gained: AddedFields | undefined
      for (const [code, n] of had) {
        const surplus = (has.get(code) ?? 0) - n
        if (surplus <= 0 || !added || NO_FIELD.test(code)) continue
        if (gained === undefined) gained = added()
        if (gained && surplus > (gained.get(code) ?? 0))
          throw fieldRefusal(`${name}: ${code.slice(0, 80)}`, 'write a field twice')
      }
      for (const code of held) {
        if (!had.has(code)) continue
        const n = has.get(code) ?? 0
        if (n === 0) throw fieldRefusal(`${name}: ${code.slice(0, 80)}`)
        has.set(code, n - 1)
      }
    }
    const place = placeOf(name)
    const left = new Map<string, number>()
    for (const key of [...unmodeledFields(out, place), ...writtenLinks(out, text(relsOf(name)))])
      left.set(key, (left.get(key) ?? 0) + 1)
    for (const key of unmodeledFields(xml, place)) {
      const n = left.get(key) ?? 0
      if (n === 0) throw fieldRefusal(`${name}: ${key.slice(0, 80)}`)
      left.set(key, n - 1)
    }
  }
}
