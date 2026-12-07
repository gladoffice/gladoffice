// SPDX-License-Identifier: Apache-2.0
// What a Word package says, read from its parse (xml.ts), not from its text: which part is
// the body and which are around it, attribute values by the Word namespace, entities decoded
// and either quote. The reader of the save's field checks (docs/spec/docs-source-roundtrip.md).
import { attributes, decode, parse as parseXml, walk, type El } from './xml'

export { attributes, decode, localName, serialize, walk, type El } from './xml'

/** a part's parse, strict: what a reader may take otherwise than another does not parse */
export const parse = (xml: string) => parseXml(xml, true)

/** the Word namespaces: Transitional and Strict */
const W = new Set([
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
])

/**
 * an attribute's value, decoded; a `w:` one by the prefixes the element's scope binds to the
 * Word namespace (by `w:` itself only where none is declared: a fragment)
 */
export const value = (el: El, name: string): string | undefined => {
  const bound = name.startsWith('w:')
    ? [...el.scope].filter(([p, ns]) => W.has(ns) && p).map(([p]) => `${p}:${name.slice(2)}`)
    : []
  const names = bound.length ? bound : [name]
  const own = attributes(el.open)
  for (const n of names) {
    const raw = own.get(n)
    if (raw !== undefined) return decode(raw)
  }
  return undefined
}

/** the character data of an element's own text, decoded, a CDATA section's as written */
export function characters(el: El): string {
  let out = ''
  for (const k of el.kids)
    if (typeof k !== 'string') out += characters(k)
    else if (k.startsWith('<![CDATA[')) out += k.slice(9, -3)
    else if (!k.startsWith('<')) out += decode(k)
  return out
}

/**
 * an instruction as compared: trimmed, each run of white space outside quotes one space (a
 * quoted switch keeps its own)
 */
export function instruction(instr: string): string {
  let out = ''
  let quoted = false
  for (const char of instr.trim()) {
    if (char === '"') quoted = !quoted
    if (!quoted && /\s/.test(char)) {
      if (!out.endsWith(' ')) out += ' '
    } else out += char
  }
  return out
}

/** the part a relationship target names, from the .rels part that holds it */
export function resolveTarget(relsPart: string, target: string): string {
  let t: string
  try {
    t = decodeURIComponent(target.split('#')[0]!)
  } catch {
    t = target
  }
  // a backslash is a folder separator, as the reader takes it (`sub\footer1.xml`)
  t = t.replace(/\\/g, '/')
  // from the package root (a leading `/`) or the folder of the part the .rels belongs to
  const base = t.startsWith('/')
    ? []
    : relsPart
        .replace(/_rels\/[^/]*\.rels$/, '')
        .split('/')
        .filter(Boolean)
  for (const seg of t.split('/')) {
    if (seg === '..') base.pop()
    else if (seg && seg !== '.') base.push(seg)
  }
  return base.join('/')
}

/** the .rels part of `part` (`word/document.xml` → `word/_rels/document.xml.rels`) */
export const relsPartOf = (part: string) => part.replace(/([^/]*)$/, '_rels/$1.rels')

/** a package relationship type, Transitional or Strict, of the kind `kinds` names */
const relType = (kinds: string) =>
  new RegExp(
    `^http://(?:schemas\\.openxmlformats\\.org/officeDocument/2006/relationships|purl\\.oclc\\.org/ooxml/officeDocument/relationships)/(${kinds})$`,
  )

/** the relationship types of the parts around a Word body */
const AROUND = relType('header|footer|footnotes|endnotes|comments')
const OFFICE_DOCUMENT = relType('officeDocument')

/** a part around a Word body and its kind */
export interface AroundPart {
  part: string
  kind: 'header' | 'footer' | 'footnotes' | 'endnotes' | 'comments'
  /** its relationship's id */
  id: string
}

/**
 * the parts around a Word body (headers, footers, footnotes, endnotes, comments): those the main part's
 * relationships (`rels`, the text of `relsPartOf(main)`) name by their type, whatever the
 * parts are called; null when the relationships do not parse
 */
export function aroundParts(main: string, rels: string): AroundPart[] | null {
  const root = parse(rels)?.root
  if (!root) return null
  const out: AroundPart[] = []
  for (const rel of walk(root)) {
    const kind = AROUND.exec(value(rel, 'Type') ?? '')?.[1] as AroundPart['kind'] | undefined
    if (!kind || value(rel, 'TargetMode') === 'External') continue
    out.push({
      part: resolveTarget(relsPartOf(main), value(rel, 'Target') ?? ''),
      kind,
      id: value(rel, 'Id') ?? '',
    })
  }
  return out
}

/** a part's text: UTF-8, or UTF-16 by its byte order mark */
export function partText(bytes: Uint8Array): string {
  const sixteen =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : 'utf-8'
  return new TextDecoder(sixteen).decode(bytes)
}

/**
 * The main document's part name: the first package relationship (`_rels/.rels`) of the
 * officeDocument type (a vendor's `…/officeDocument` is not it) whose part the package has
 * (`has`, when given). The one resolver of the Word reader, the save's check, the CLI and the
 * repair.
 */
export function mainPartName(rels: string, has?: (part: string) => boolean): string | undefined {
  const doc = parse(rels)
  if (!doc) return undefined
  for (const rel of walk(doc.root)) {
    if (!OFFICE_DOCUMENT.test(value(rel, 'Type') ?? '')) continue
    if (value(rel, 'TargetMode') === 'External') continue
    const target = resolveTarget('_rels/.rels', value(rel, 'Target') ?? '')
    if (target && (!has || has(target))) return target
  }
  return undefined
}

/**
 * The page number or count a header or footer field shows, as the Word reader's header
 * reader reads it (docx-engine parse.ts), on the decoded instruction.
 * Exactly `PAGE` or `NUMPAGES`, bare or with Word's default `\* MERGEFORMAT` (it keeps
 * formatting on update only; the writer writes them bare); any other switch (`\* ROMAN`) or
 * field there the reader keeps as its text.
 */
export function hfPageField(instr: string): 'PAGE' | 'NUMPAGES' | null {
  const m = /^\s*(PAGE|NUMPAGES)(?:\s+\\\*\s*MERGEFORMAT)?\s*$/i.exec(instr)
  const kind = m?.[1]
  return kind === 'PAGE' || kind === 'NUMPAGES' ? kind : null
}
