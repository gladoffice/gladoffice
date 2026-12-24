// SPDX-License-Identifier: Apache-2.0
// The markup of an original paragraph that no run of the model holds, for a rewrite of it
// (docs/spec/docs-source-roundtrip.md, Writer hygiene).
import { xmlSegments } from '../generate'
import {
  CITATION_FIELD_RE,
  convertibleHyperlink,
  FORMULA_FIELD_RE,
  MERGE_CONTROL_FIELD_RE,
  SIMPLE_INLINE_FIELD_RE,
} from '../parse-props'
import { decodeEntities } from '../parse-xml-text'
import { PLUGIN_CITATION_FIELD_RE } from './citation-fields'

/**
 * The bookmark starts and ends of an original paragraph, as they are (a text box's are the
 * box's), for a rewrite of it: its ids stay, so a bookmark that ends in another paragraph
 * stays paired. A start whose name `keep` refuses goes, with its end here.
 */
export function bookmarkMarkers(pXml: string, keep: (name: string) => boolean = () => true) {
  const own = pXml.replace(TEXTBOX_RE, '')
  const dropped = new Set<string>()
  const names = new Set<string>()
  let starts = ''
  let ends = ''
  for (const [xml, kind] of own.matchAll(/<w:bookmark(Start|End)\b[^>]*\/>/g)) {
    const id = /\bw:id=(["'])(.*?)\1/.exec(xml)?.[2] ?? ''
    if (kind === 'End') {
      if (!dropped.has(id)) ends += xml
      continue
    }
    const name = decodeEntities(/\bw:name=(["'])(.*?)\1/.exec(xml)?.[2] ?? '')
    if (keep(name)) {
      names.add(name)
      starts += xml
    } else dropped.add(id)
  }
  return { starts, ends, names }
}

const TEXTBOX_RE = /<w:txbxContent\b[\s\S]*?<\/w:txbxContent>/g
// a reference is a run of its own: only its properties beside it, never past its run's end
export const COMMENT_MARKER_RE =
  /<w:commentRange(Start|End)\b[^>]*?(?:\/>|>\s*<\/w:commentRange(?:Start|End)>)|<w:r\b[^>]*>\s*(?:<w:rPr\b[^>]*\/>|<w:rPr\b[^>]*>(?:(?!<\/w:r>)[\s\S])*?<\/w:rPr>)?\s*<w:comment(Reference)\b[^>]*\/>\s*<\/w:r>/g
const FIELD_TOKEN_RE =
  /<w:fldChar\b[^>]*?\bw:fldCharType=["'](begin|separate|end)["'][^>]*>|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>/g
// what the reader turns into a run or a link whatever its result (extractRuns); it drops
// any other field whose result shows nothing
const MODELED_FIELD_RE = /^\s*(?:XE|TA|TC|REF|MERGEFIELD|STYLEREF|FORMCHECKBOX|FORMDROPDOWN|EQ)\b/i
const SHOWN_RE = /<w:t\b[^>]*>[^<]|<w:(?:tab|br|cr|sym|noBreakHyphen|softHyphen|ptab)\b/
const WRAPPER_RE =
  /<(\/?)w:(?:ins|del|hyperlink|smartTag|sdt|customXml|fldSimple|moveFrom|moveTo)(?=[\s>/])[^>]*?(\/?)>/g
const idOf = (xml: string) => /\bw:id=(["'])(.*?)\1/.exec(xml)?.[2] ?? ''

/** `kind:id` of every comment marker of `xml` */
export const commentKeys = (xml: string) =>
  new Set([...xml.matchAll(COMMENT_MARKER_RE)].map((m) => `${m[1] ?? m[2]}:${idOf(m[0])}`))

/** whether the reader turns a field with instruction `instr` into something of its own */
export const modeledField = (instr: string) =>
  MODELED_FIELD_RE.test(instr) ||
  convertibleHyperlink(instr) !== null ||
  SIMPLE_INLINE_FIELD_RE.test(instr) ||
  PLUGIN_CITATION_FIELD_RE.test(instr)

/** whether the reader makes a run of a field without a result (a mail-merge rule, a formula) */
const readWithoutResult = (instr: string, nested: boolean) =>
  modeledField(instr) ||
  !instr.trim() ||
  CITATION_FIELD_RE.test(instr) ||
  (nested
    ? /^\s*(?:IF|SKIPIF|NEXTIF)\b/.test(instr)
    : MERGE_CONTROL_FIELD_RE.test(instr) || FORMULA_FIELD_RE.test(instr))

/** the outermost complex fields of `xml` the reader drops: an unmodeled instruction whose
 * result shows nothing, not inside or across a revision or link (not ours to move); and the
 * runs of a field begun in an earlier paragraph, which the reader skips: its code and
 * separate (`code`, for the paragraph's start) and its end (with `out`, for its end) */
function droppedFields(xml: string) {
  const wrappers = [...xml.matchAll(WRAPPER_RE)]
  const openAt = (at: number) =>
    wrappers.reduce((n, w) => n + (w.index >= at || w[2] ? 0 : w[1] ? -1 : 1), 0)
  const runStart = (at: number) =>
    Math.max(xml.lastIndexOf('<w:r>', at), xml.lastIndexOf('<w:r ', at))
  let out = ''
  let code = ''
  let closes = ''
  let depth = 0
  let start = 0
  let instr = ''
  for (const m of xml.matchAll(FIELD_TOKEN_RE)) {
    // code, separate or end of a field begun in an earlier paragraph
    const at = depth === 0 ? runStart(m.index) : -1
    const run = at >= 0 && !openAt(at) ? xml.slice(at, xml.indexOf('</w:r>', m.index) + 6) : ''
    if (!m[1]) {
      if (depth === 1) instr += decodeEntities(m[2] ?? '')
      code += run
    } else if (m[1] === 'separate' && depth === 0) {
      code += run
    } else if (m[1] === 'end' && depth === 0) {
      closes += run
    } else if (m[1] === 'begin') {
      if (depth++ > 0) continue
      start = runStart(m.index)
      instr = ''
    } else if (m[1] === 'end' && depth > 0 && --depth === 0) {
      const end = xml.indexOf('</w:r>', m.index) + '</w:r>'.length
      const span = xml.slice(start, end)
      if (
        start >= 0 &&
        !readWithoutResult(instr, /["']begin["'][\s\S]*["']begin["']/.test(span)) &&
        !SHOWN_RE.test(span) &&
        !openAt(start) &&
        !openAt(end)
      )
        out += span
    }
  }
  return { out: out + closes, code }
}

/**
 * What a rewrite of an original paragraph (`original`) does not write of it: the markers of
 * a comment no run of the model holds (`carried`: a range over paragraphs or cells, or around
 * no text) and not written (`written`, commentKeys), and the fields the reader drops. The
 * starts go after the rewrite's properties, the ends at its end (withMarkers).
 */
export function lostMarkers(
  original: string,
  written: ReadonlySet<string>,
  carried: ReadonlySet<string>,
) {
  if (!/<w:comment|<w:fldChar|<w:instrText|<w:sdt[\s>]/.test(original))
    return { starts: '', ends: '' }
  const own = original.replace(TEXTBOX_RE, '')
  let starts = ''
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
  let ends = ''
  const nested: { id: string; xml: string }[] = []
  for (const c of controls) {
    const parent = c.parent === undefined ? undefined : controls[c.parent]!
    if (!holdsNothing(c) || (parent && holdsNothing(parent))) continue
    if (!parent) ends += xmlOf(c)
    else {
      const id = /^<w:sdt\b[^>]*>\s*<w:sdtPr>(?:(?!<\/w:sdtPr>)[\s\S])*?<w:id w:val="([^"]*)"/.exec(
        xmlOf(parent),
      )?.[1]
      if (id !== undefined) nested.push({ id, xml: xmlOf(c) })
    }
  }
  for (const m of own.matchAll(COMMENT_MARKER_RE)) {
    const id = idOf(m[0])
    if (carried.has(id) || written.has(`${m[1] ?? m[2]}:${id}`)) continue
    if (m[1] === 'Start') starts += m[0]
    else ends += m[0]
  }
  const fields = droppedFields(own)
  return { starts: fields.code + starts, ends: fields.out + ends, nested }
}

export type Markers = { starts: string; ends: string; nested?: { id: string; xml: string }[] }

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
  const keyOf = (m: RegExpMatchArray) => `${m[1] ?? m[2]}:${/\bw:id=(["'])(.*?)\1/.exec(m[0])?.[2]}`
  // the first start, the last end and reference of each comment
  const kept = new Map<string, number>()
  all.forEach((m, i) => {
    if (!m[1]?.startsWith('Start') || !kept.has(keyOf(m))) kept.set(keyOf(m), i)
  })
  // a range missing one of its ends (paragraphs joined) goes; its reference stays
  const unpaired = (key: string) =>
    !key.startsWith('Reference') &&
    !kept.has(key.replace(/^(Start|End)/, (k) => (k === 'Start' ? 'End' : 'Start')))
  let out = ''
  let cursor = 0
  all.forEach((m, i) => {
    if (kept.get(keyOf(m)) === i && !unpaired(keyOf(m))) return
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
