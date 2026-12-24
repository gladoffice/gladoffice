// SPDX-License-Identifier: Apache-2.0
// The markup of an original paragraph that no run of the model holds, for a rewrite of it
// (docs/spec/docs-source-roundtrip.md, Writer hygiene).
import { xmlSegments } from '../generate'
import { convertibleHyperlink, SIMPLE_INLINE_FIELD_RE } from '../parse-props'
import { decodeEntities } from '../parse-xml-text'
import { PLUGIN_CITATION_FIELD_RE } from './citation-fields'

const TEXTBOX_RE = /<w:txbxContent\b[\s\S]*?<\/w:txbxContent>/g
// a reference is a run of its own: only its properties beside it, never past its run's end
export const COMMENT_MARKER_RE =
  /<w:commentRange(Start|End)\b[^>]*?(?:\/>|>\s*<\/w:commentRange(?:Start|End)>)|<w:r\b[^>]*>\s*(?:<w:rPr\b[^>]*\/>|<w:rPr\b[^>]*>(?:(?!<\/w:r>)[\s\S])*?<\/w:rPr>)?\s*<w:comment(Reference)\b[^>]*\/>\s*<\/w:r>/g
const FIELD_TOKEN_RE =
  /<w:(?:fldChar\b[^>]*?\bw:fldCharType=["'](begin|separate|end)["']|(?:instrText|delInstrText)\b)[^>]*>/g
// what the reader turns into a run or a link whatever its result (extractRuns)
const MODELED_FIELD_RE = /^\s*(?:XE|TA|TC|REF|MERGEFIELD|STYLEREF|FORMCHECKBOX|FORMDROPDOWN|EQ)\b/i
const BOOKMARK_RE = /<w:bookmark(Start|End)\b[^>]*\/>/g
const idOf = (xml: string) => /\bw:id=(["'])(.*?)\1/.exec(xml)?.[2] ?? ''
const nameOf = (xml: string) => decodeEntities(/\bw:name=(["'])(.*?)\1/.exec(xml)?.[2] ?? '')
const commentKey = (m: RegExpMatchArray) => `${m[1] ?? m[2]}:${idOf(m[0])}`

/** whether the reader turns a field with instruction `instr` into something of its own */
export const modeledField = (instr: string) =>
  MODELED_FIELD_RE.test(instr) ||
  convertibleHyperlink(instr) !== null ||
  SIMPLE_INLINE_FIELD_RE.test(instr) ||
  PLUGIN_CITATION_FIELD_RE.test(instr)

/** the runs of a field begun in an earlier paragraph, which hold no text of this one: its code
 * and separate, and its end */
function strayFieldRuns(xml: string) {
  const code: string[] = []
  const ends: string[] = []
  let depth = 0
  for (const m of xml.matchAll(FIELD_TOKEN_RE)) {
    if (m[1] === 'begin') depth++
    else if (depth > 0) depth -= m[1] === 'end' ? 1 : 0
    else {
      const at = Math.max(xml.lastIndexOf('<w:r>', m.index), xml.lastIndexOf('<w:r ', m.index))
      const run = xml.slice(at, xml.indexOf('</w:r>', m.index) + '</w:r>'.length)
      const to = m[1] === 'end' ? ends : code
      if (at >= 0 && to.at(-1) !== run) to.push(run)
    }
  }
  return { code, ends }
}

const countOf = (xml: string, part: string) => xml.split(part).length - 1
/** the ends of the fields `xml` ends without beginning them, less those it begins only */
const endsOver = (xml: string) =>
  [...xml.matchAll(FIELD_TOKEN_RE)].reduce(
    (n, m) => n + (m[1] === 'end' ? 1 : m[1] === 'begin' ? -1 : 0),
    0,
  )

export type Markers = { starts: string; ends: string; nested?: { id: string; xml: string }[] }

/**
 * What an original paragraph holds beside its runs and its rewrite `written` (the paragraph, or
 * the cell it is in: `whole`, as it was) does not: found by comparing the two, never by what the
 * reader or the writer should have done with it. What the document says goes first: `names`, the
 * bookmarks it still holds here, and `carried`, the comments some run holds. Ids stay, so a
 * range that ends in another paragraph stays paired. The starts go after the rewrite's
 * properties, the ends at its end (withMarkers).
 */
export function lostMarkers(
  original: string,
  written: string,
  held: { names?: ReadonlySet<string>; carried?: ReadonlySet<string>; whole?: string } = {},
): Markers {
  const { names, carried, whole = original } = held
  const own = original.replace(TEXTBOX_RE, '')
  const out = written.replace(TEXTBOX_RE, '')
  const stray = strayFieldRuns(own)
  let starts = stray.code.filter((run) => countOf(out, run) < countOf(whole, run)).join('')
  let ends = stray.ends.slice(0, Math.max(0, endsOver(whole) - endsOver(out))).join('')

  const has = new Set<string>()
  for (const [xml, kind] of out.matchAll(BOOKMARK_RE))
    has.add(`${kind}:${idOf(xml)}`).add(`Name:${nameOf(xml)}`)
  const dropped = new Set<string>()
  for (const [xml, kind] of own.matchAll(BOOKMARK_RE)) {
    const id = idOf(xml)
    const name = nameOf(xml)
    if (kind === 'End') {
      if (!dropped.has(id) && !has.has(`End:${id}`)) ends += xml
    } else if (!has.has(`Name:${name}`) && (names?.has(name) ?? true)) starts += xml
    else if (!has.has(`Start:${id}`)) dropped.add(id)
  }

  // a control with nothing in it (or only such controls) holds no run to carry it: it goes to
  // the end of the paragraph, or of the control it was nested in
  const controls: { start: number; end: number; parent?: number }[] = []
  const open: number[] = []
  for (const m of own.matchAll(/<w:sdt[\s>]|<\/w:sdt>/g)) {
    if (m[0] !== '</w:sdt>') {
      controls.push({ start: m.index, end: -1, parent: open.at(-1) })
      open.push(controls.length - 1)
    } else if (open.length) controls[open.pop()!]!.end = m.index + m[0].length
  }
  const xmlOf = (c: (typeof controls)[number]) => own.slice(c.start, c.end)
  const holdsNothing = (c: (typeof controls)[number]) =>
    c.end > 0 &&
    !xmlOf(c)
      .replace(
        /<w:sdtPr>[\s\S]*?<\/w:sdtPr>|<w:sdtEndPr\s*\/>|<w:sdtEndPr>[\s\S]*?<\/w:sdtEndPr>/g,
        '',
      )
      .replace(/<\/?w:sdt(?:Content)?(?:\s[^>]*)?\/?>|\s/g, '')
  const nested: { id: string; xml: string }[] = []
  for (const c of controls) {
    const parent = c.parent === undefined ? undefined : controls[c.parent]!
    if (!holdsNothing(c) || (parent && holdsNothing(parent)) || out.includes(xmlOf(c))) continue
    if (!parent) ends += xmlOf(c)
    else {
      const id = /^<w:sdt\b[^>]*>\s*<w:sdtPr>(?:(?!<\/w:sdtPr>)[\s\S])*?<w:id w:val="([^"]*)"/.exec(
        xmlOf(parent),
      )?.[1]
      if (id !== undefined) nested.push({ id, xml: xmlOf(c) })
    }
  }

  const comments = new Set([...written.matchAll(COMMENT_MARKER_RE)].map(commentKey))
  for (const m of own.matchAll(COMMENT_MARKER_RE)) {
    if (carried?.has(idOf(m[0])) || comments.has(commentKey(m))) continue
    if (m[1] === 'Start') starts += m[0]
    else ends += m[0]
  }
  return { starts, ends, nested }
}

/**
 * a paragraph with `starts` after its properties, `ends` at its end and each `nested` at the
 * end of its control (by w:id; one whose control is not written goes)
 */
export function withMarkers(pXml: string, { starts, ends, nested }: Markers) {
  for (const { id, xml } of nested ?? []) {
    const at = pXml.indexOf(`<w:id w:val="${id}"/>`)
    const sdt = Math.max(pXml.lastIndexOf('<w:sdt>', at), pXml.lastIndexOf('<w:sdt ', at))
    if (at < 0 || sdt < 0) continue
    let depth = 0
    const tags = /<w:sdt[\s>]|<\/w:sdt>/g
    tags.lastIndex = sdt
    for (let m = tags.exec(pXml); m; m = tags.exec(pXml)) {
      depth += m[0] === '</w:sdt>' ? -1 : 1
      if (depth) continue
      const close = pXml.lastIndexOf('</w:sdtContent>', m.index)
      pXml = pXml.slice(0, close) + xml + pXml.slice(close)
      break
    }
  }
  if (!starts && !ends) return pXml
  // Word's empty paragraph
  if (/^<w:p\b[^>]*\/>$/.test(pXml)) pXml = `${pXml.slice(0, -2)}></w:p>`
  const open = /^<w:p\b[^>]*>/.exec(pXml)?.[0]
  if (!open || !pXml.endsWith('</w:p>')) return pXml
  const pPr = pXml.startsWith('<w:pPr', open.length)
    ? (xmlSegments(pXml, 'w:pPr', open.length, pXml.length)[0]?.end ?? open.length)
    : open.length
  return pXml.slice(0, pPr) + starts + pXml.slice(pPr, -'</w:p>'.length) + ends + '</w:p>'
}

/** a comment's first start and last end and reference: Enter inside its text writes its
 * markers in both halves */
function oneMarkerPerComment(xml: string): string {
  // a text box's VML fallback repeats its markers for readers that take that branch
  const fallbacks = [...xml.matchAll(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g)]
  const all = [...xml.matchAll(COMMENT_MARKER_RE)].filter(
    (m) => !fallbacks.some((f) => m.index > f.index && m.index < f.index + f[0].length),
  )
  // the first start, the last end and reference of each comment
  const kept = new Map<string, number>()
  all.forEach((m, i) => {
    if (!m[1]?.startsWith('Start') || !kept.has(commentKey(m))) kept.set(commentKey(m), i)
  })
  // a range missing one of its ends (paragraphs joined) goes; its reference stays
  const unpaired = (key: string) =>
    !key.startsWith('Reference') &&
    !kept.has(key.replace(/^(Start|End)/, (k) => (k === 'Start' ? 'End' : 'Start')))
  let out = ''
  let cursor = 0
  all.forEach((m, i) => {
    if (kept.get(commentKey(m)) === i && !unpaired(commentKey(m))) return
    out += xml.slice(cursor, m.index)
    cursor = m.index + m[0].length
  })
  return cursor ? out + xml.slice(cursor) : xml
}

/**
 * The comment markers of a written body: one pair and one reference each, and no range for a
 * comment anchored by its reference alone (LibreOffice): the reader puts it on the run before
 * it, and the rewrite gives every comment a range.
 */
export function settleComments(xml: string, original: string): string {
  const idsOf = (re: RegExp) => new Set([...original.matchAll(re)].map((m) => m[1]))
  const ranged = idsOf(/<w:commentRange(?:Start|End)\b[^>]*?w:id="([^"]*)"/g)
  const alone = idsOf(/<w:commentReference\b[^>]*?w:id="([^"]*)"/g)
  for (const id of ranged) alone.delete(id)
  if (alone.size)
    xml = xml.replace(/<w:commentRange(?:Start|End)\b[^>]*?w:id="([^"]*)"[^>]*\/>/g, (tag, id) =>
      alone.has(id) ? '' : tag,
    )
  return oneMarkerPerComment(xml)
}
