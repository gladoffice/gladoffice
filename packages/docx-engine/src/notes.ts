// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { leftOutPieces, markLeftOut } from './parse-fields'
import { decodeEntities, onOffTagIn } from './parse-xml-text'
import { patchParagraphTexts } from './text-patch'
import type { NoteInfo, NoteRun, StyleDisplay, TextOutline } from './types'
import { escapeXmlAttr, escapeXmlText } from './xml-utils'

/**
 * Footnotes / endnotes part handling (word/footnotes.xml, word/endnotes.xml).
 *
 * Both parts share one schema: a list of w:footnote / w:endnote elements.
 * Entries carrying a w:type attribute (separator, continuationSeparator, ...)
 * are structural and must be preserved; only typeless entries are real notes.
 */

export type NoteKind = 'footnote' | 'endnote'

const ROOT: Record<NoteKind, string> = { footnote: 'w:footnotes', endnote: 'w:endnotes' }
const ENTRY: Record<NoteKind, string> = { footnote: 'w:footnote', endnote: 'w:endnote' }

export const NOTE_PART_PATH: Record<NoteKind, string> = {
  footnote: 'word/footnotes.xml',
  endnote: 'word/endnotes.xml',
}

export const NOTE_REL_TYPE: Record<NoteKind, string> = {
  footnote: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes',
  endnote: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes',
}

export const NOTE_CONTENT_TYPE: Record<NoteKind, string> = {
  footnote: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
  endnote: 'application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml',
}

const NOTE_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

/**
 * Root attributes for a regenerated part. Entries are spliced back in as original bytes, so
 * the root has to keep declaring whatever prefixes those bytes use: Word puts w14:paraId on
 * every paragraph it writes, and a literal namespace list leaves that prefix unbound.
 *
 * `required` lists namespaces the rebuild itself emits (e.g. w14 on rebuilt comments): they
 * are appended when the reused original root does not declare them, since an original from
 * a non-Word producer may bind fewer prefixes than our generated markup uses.
 */
export function rootAttributes(
  originalXml: string | null,
  rootTag: string,
  fallback: string,
  required: Record<string, string> = {},
): string {
  const attrs = originalXml
    ? new RegExp(`<${rootTag}\\b([^>]*?)/?>`).exec(originalXml)?.[1]?.trim()
    : undefined
  const base = attrs && attrs.includes('xmlns:') ? attrs : fallback
  const missing = Object.entries(required)
    .filter(([prefix]) => !base.includes(`xmlns:${prefix}=`))
    .map(([prefix, uri]) => ` xmlns:${prefix}="${uri}"`)
    .join('')
  return base + missing
}

/**
 * The note's self-reference mark run (`<w:footnoteRef/>` / `<w:endnoteRef/>`).
 * Tolerates the spaced self-closing form (`<w:footnoteRef />`, .NET XmlWriter /
 * Open XML SDK output) and the open/close pair; the exact `<w:footnoteRef/>`
 * match hid every note number in such documents.
 */
const NOTE_REF_MARK_RE = /<w:(?:footnote|endnote)Ref\b\s*\/?>/

/** character styles by id (StyleInfo subset): a note run's w:rStyle formats it */
export type NoteCharStyles = ReadonlyMap<string, { display?: StyleDisplay }>

/** real notes (separator entries excluded), in file order */
export function parseNotesXml(xml: string, kind: NoteKind, styles?: NoteCharStyles): NoteInfo[] {
  return noteEntriesOf(xml, kind).map(({ id, text, xml: entryXml }) => {
    const richParas = noteRichParas(entryXml, styles)
    const hasFormat = richParas.some((paras) =>
      paras.some(
        (r) =>
          r.bold ||
          r.italic ||
          r.underline ||
          r.strike ||
          r.color ||
          r.sizeHalfPoints ||
          r.caps ||
          r.fontAscii ||
          r.vertAlign ||
          r.textOutline,
      ),
    )
    const styleId = /<w:pStyle w:val="([^"]+)"/.exec(entryXml)?.[1]
    const spacing = noteDirectSpacing(entryXml)
    const indent = noteDirectIndent(entryXml)
    // Word draws the entry number only where a self-reference mark run exists
    // (empty-body notes keep their line but show no numeral — Word probe 2026-09-01)
    const noRefMark = !NOTE_REF_MARK_RE.test(entryXml)
    const leftOut = leftOutPieces(noteParasText(entryXml, (para) => markLeftOut(para, styles)))
    return {
      id,
      text,
      ...(leftOut ? { leftOut } : {}),
      ...(hasFormat ? { richParas } : {}),
      ...(styleId ? { styleId } : {}),
      ...(/ADDIN\s+(?:ZOTERO_|CSL_)/.test(entryXml) ? { zoteroField: true as const } : {}),
      ...(spacing ? { spacing } : {}),
      ...(indent ? { indent } : {}),
      ...(noRefMark ? { noRefMark: true as const } : {}),
    }
  })
}

/**
 * The footnote separator entry's paragraph (w:type="separator"): its style and direct
 * spacing size the line Word reserves above the notes. Undefined without a separator.
 */
export function noteSeparatorPara(
  xml: string,
): { styleId?: string; spacing?: NoteInfo['spacing'] } | undefined {
  const entry = /<w:footnote\b[^>]*w:type="separator"[^>]*>([\s\S]*?)<\/w:footnote>/.exec(xml)?.[1]
  if (entry === undefined) return undefined
  const styleId = /<w:pStyle w:val="([^"]+)"/.exec(entry)?.[1]
  const spacing = noteDirectSpacing(entry)
  return { ...(styleId ? { styleId } : {}), ...(spacing ? { spacing } : {}) }
}

/** direct w:spacing attrs of the first note paragraph (they override the style chain) */
function noteDirectSpacing(entryXml: string): NoteInfo['spacing'] {
  const pPr = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(entryXml)?.[0]
  const sp = pPr && /<w:spacing [^>]*\/>/.exec(pPr)?.[0]
  if (!sp) return undefined
  const num = (attr: string): number | undefined => {
    const v = new RegExp(`w:${attr}="(-?\\d+)"`).exec(sp)?.[1]
    return v === undefined ? undefined : parseInt(v, 10)
  }
  const rule = /w:lineRule="(auto|atLeast|exact)"/.exec(sp)?.[1] as
    'auto' | 'atLeast' | 'exact' | undefined
  const before = num('before')
  const after = num('after')
  const line = num('line')
  if (before === undefined && after === undefined && line === undefined) return undefined
  return {
    ...(before !== undefined ? { beforeTwips: before } : {}),
    ...(after !== undefined ? { afterTwips: after } : {}),
    ...(line !== undefined ? { lineRawTwips: line, lineRule: rule ?? 'auto' } : {}),
  }
}

/** direct w:ind of the first note paragraph (hanging kept as a negative first line) */
function noteDirectIndent(entryXml: string): NoteInfo['indent'] {
  const pPr = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(entryXml)?.[0]
  const ind = pPr && /<w:ind\s[^>]*\/?>/.exec(pPr)?.[0]
  if (!ind) return undefined
  const num = (attr: string): number | undefined => {
    const v = new RegExp(`\\bw:${attr}="(-?\\d+)"`).exec(ind)?.[1]
    return v === undefined ? undefined : parseInt(v, 10)
  }
  const left = num('left') ?? num('start')
  const hanging = num('hanging')
  const firstLine = hanging !== undefined ? -hanging : num('firstLine')
  if (left === undefined && firstLine === undefined) return undefined
  return {
    ...(left !== undefined ? { leftTwips: left } : {}),
    ...(firstLine !== undefined ? { firstLineTwips: firstLine } : {}),
  }
}

/** Display runs per paragraph (bold/italic/underline/strike, color, size); the footnote self-reference mark run is skipped */
function noteRichParas(entryXml: string, styles?: NoteCharStyles): NoteRun[][] {
  const out: NoteRun[][] = []
  // the self-closing form first: the open-to-close alternative would swallow it
  const pRe = /<w:p(?:\s[^>]*)?\/>|<w:p[\s>][\s\S]*?<\/w:p>/g
  let p: RegExpExecArray | null
  const flag = (rPr: string, tag: string) => onOffTagIn(rPr, `w:${tag}`) === true
  while ((p = pRe.exec(entryXml)) !== null) {
    const runs: NoteRun[] = []
    const rRe = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g
    let r: RegExpExecArray | null
    while ((r = rRe.exec(p[0])) !== null) {
      const inner = r[1]
      if (NOTE_REF_MARK_RE.test(inner)) continue
      // tracked-deleted text (w:delText) is shown struck through, like Word's markup view;
      // it stays out of the note's editable text
      const deleted = notePlainText(inner, 'w:delText')
      const text = notePlainText(inner) || deleted
      if (!text) continue
      const rPr = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(inner)?.[0] ?? ''
      const run: NoteRun = { text }
      if (text === deleted) run.strike = true
      const vertAlign = /<w:vertAlign\b[^>]*w:val="(superscript|subscript)"/.exec(rPr)?.[1]
      if (vertAlign) run.vertAlign = vertAlign as NoteRun['vertAlign']
      if (flag(rPr, 'b')) run.bold = true
      if (flag(rPr, 'i')) run.italic = true
      // w:u is not a boolean prop: underline needs an explicit non-"none" w:val
      const uVal = /<w:u\s[^>]*w:val="([^"]*)"/.exec(rPr)?.[1]
      if (uVal && uVal !== 'none') run.underline = true
      if (flag(rPr, 'strike')) run.strike = true
      const color = /<w:color [^>]*w:val="([0-9A-Fa-f]{6})"/.exec(rPr)?.[1]
      if (color) run.color = color.toUpperCase()
      const sz = /<w:sz [^>]*w:val="(\d+)"/.exec(rPr)?.[1]
      if (sz) run.sizeHalfPoints = parseInt(sz, 10)
      const rFonts = /<w:rFonts\b[^>]*>/.exec(rPr)?.[0]
      const fontAscii =
        rFonts && (/\bw:ascii="([^"]+)"/.exec(rFonts) ?? /\bw:hAnsi="([^"]+)"/.exec(rFonts))?.[1]
      if (fontAscii) run.fontAscii = fontAscii
      if (flag(rPr, 'caps')) run.caps = 'all'
      else if (flag(rPr, 'smallCaps')) run.caps = 'small'
      const outline = noteTextOutline(rPr)
      if (outline) run.textOutline = outline
      const rStyle = /<w:rStyle\s[^>]*w:val="([^"]+)"/.exec(rPr)?.[1]
      const charStyle = rStyle ? styles?.get(rStyle)?.display : undefined
      if (charStyle) withCharStyle(run, rPr, charStyle)
      runs.push(run)
    }
    out.push(runs)
  }
  // Strip the first paragraph's leading space (spacer after the self-reference
  // mark); a spacer that was its own run empties out and is dropped entirely
  if (out[0]?.[0]) {
    out[0][0].text = out[0][0].text.replace(/^\s+/, '')
    if (out[0][0].text === '') out[0].shift()
  }
  return out
}

/** the run's character style fills what its own rPr leaves unset (Word: direct formatting wins) */
function withCharStyle(run: NoteRun, rPr: string, style: StyleDisplay): void {
  const own = (tag: string) => new RegExp(`<w:${tag}\\b`).test(rPr)
  if (!own('b') && style.bold) run.bold = true
  if (!own('i') && style.italic) run.italic = true
  if (!own('u') && style.underline) run.underline = true
  if (!own('strike') && style.strike) run.strike = true
  if (!own('color') && style.color && style.color !== 'auto') run.color = style.color.toUpperCase()
  if (!own('sz') && style.sizeHalfPoints) run.sizeHalfPoints = style.sizeHalfPoints
  if (!own('rFonts') && style.fontAscii) run.fontAscii = style.fontAscii
  if (!own('caps') && !own('smallCaps') && style.caps && style.caps !== 'none')
    run.caps = style.caps
}

/** w14:textOutline with a solid srgb fill (theme colours need the full parser) */
function noteTextOutline(rPr: string): TextOutline | undefined {
  const m = /<w14:textOutline\b([^>]*)>([\s\S]*?)<\/w14:textOutline>/.exec(rPr)
  if (!m) return undefined
  const widthEmu = parseInt(/\bw14:w="(\d+)"/.exec(m[1])?.[1] ?? '', 10)
  const solid = /<w14:solidFill>([\s\S]*?)<\/w14:solidFill>/.exec(m[2])?.[1]
  const color = solid && /<w14:srgbClr w14:val="([0-9A-Fa-f]{6})"/.exec(solid)?.[1]
  if (!(widthEmu > 0) || !color) return undefined
  const alphaRaw = parseInt(/<w14:alpha w14:val="(\d+)"/.exec(solid)?.[1] ?? '', 10)
  return {
    color: color.toUpperCase(),
    widthPt: Math.round((widthEmu / 12700) * 100) / 100,
    ...(alphaRaw >= 0 && alphaRaw < 100000 ? { alpha: alphaRaw / 100000 } : {}),
  }
}

/** typeless (real) note entries with their exact XML slice + plain text */
function noteEntriesOf(
  xml: string,
  kind: NoteKind,
): Array<{ id: string; text: string; xml: string }> {
  const out: Array<{ id: string; text: string; xml: string }> = []
  const entry = ENTRY[kind]
  // the attribute run must not end in "/" so a self-closing empty entry
  // ("<w:footnote w:id="1"/>") is not read as an open tag over the next entry
  const re = new RegExp(`<${entry}(\\s[^>]*[^/>])?>([\\s\\S]*?)</${entry}>`, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1] ?? ''
    if (/w:type=(?:"[^"]*"|'[^']*')/.test(attrs)) continue // separator / continuation entries
    const id = /w:id=(?:"([^"]+)"|'([^']+)')/.exec(attrs)?.slice(1, 3).find(Boolean)
    if (!id) continue
    out.push({ id, text: noteParasText(m[2]), xml: m[0] })
  }
  return out
}

/** a note's text, a line for each paragraph; `read` changes a paragraph's XML before */
function noteParasText(xml: string, read = (para: string) => para): string {
  // the self-closing form first: the open-to-close alternative would swallow it
  const paras = xml.match(/<w:p(?:\s[^>]*)?\/>|<w:p[\s>][\s\S]*?<\/w:p>/g) ?? []
  // the first paragraph starts with the self-reference mark + a spacer
  return paras
    .map((para, i) => {
      const text = notePlainText(read(para))
      return i ? text : text.trimStart()
    })
    .join('\n')
}

function notePlainText(xml: string, tag = 'w:t'): string {
  const texts: string[] = []
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) texts.push(m[1])
  return decodeEntities(texts.join(''))
}

/** default separator entries required by Word when the part is created fresh */
function separatorEntries(kind: NoteKind): string {
  const entry = ENTRY[kind]
  return (
    `<${entry} w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></${entry}>` +
    `<${entry} w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></${entry}>`
  )
}

/** one rich display run → run XML (size/font/bold…; save-side of NoteRun) */
function noteRunXml(run: NoteRun): string {
  const props: string[] = []
  const fonts: string[] = []
  if (run.fontAscii) {
    fonts.push(
      `w:ascii="${escapeXmlAttr(run.fontAscii)}" w:hAnsi="${escapeXmlAttr(run.fontAscii)}"`,
    )
  }
  if (run.font) fonts.push(`w:eastAsia="${escapeXmlAttr(run.font)}"`)
  if (fonts.length > 0) props.push(`<w:rFonts ${fonts.join(' ')}/>`)
  if (run.bold) props.push('<w:b/>')
  if (run.italic) props.push('<w:i/>')
  if (run.underline) props.push('<w:u w:val="single"/>')
  if (run.strike) props.push('<w:strike/>')
  if (run.vertAlign) props.push(`<w:vertAlign w:val="${run.vertAlign}"/>`)
  if (run.color) props.push(`<w:color w:val="${escapeXmlAttr(run.color)}"/>`)
  if (run.sizeHalfPoints) {
    props.push(`<w:sz w:val="${run.sizeHalfPoints}"/><w:szCs w:val="${run.sizeHalfPoints}"/>`)
  }
  const rPr = props.length > 0 ? `<w:rPr>${props.join('')}</w:rPr>` : ''
  return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXmlText(run.text)}</w:t></w:r>`
}

function noteEntryXml(kind: NoteKind, note: NoteInfo): string {
  const entry = ENTRY[kind]
  const refTag = kind === 'footnote' ? 'w:footnoteRef' : 'w:endnoteRef'
  if (note.richParas?.length) {
    // rich rebuild (P17): runs keep their measured size/font, the reference
    // mark + spacer shrink to the first run's size, and the paragraph pins
    // single spacing — a note rendered from measured source content must not
    // inflate past its source area via template docDefaults (after=120,
    // line=276) or a body-sized marker run
    const paras = note.richParas.map((runs, i) => {
      const sz = runs[0]?.sizeHalfPoints
      const szXml = sz ? `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>` : ''
      const refRun =
        i === 0
          ? `<w:r><w:rPr><w:vertAlign w:val="superscript"/>${szXml}</w:rPr><${refTag}/></w:r>` +
            `<w:r>${sz ? `<w:rPr>${szXml}</w:rPr>` : ''}<w:t xml:space="preserve"> </w:t></w:r>`
          : ''
      const pPr = '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>'
      return `<w:p>${pPr}${refRun}${runs.map(noteRunXml).join('')}</w:p>`
    })
    return `<${entry} w:id="${escapeXmlAttr(note.id)}">${paras.join('')}</${entry}>`
  }
  const paras = note.text.split('\n').map((line, i) => {
    // OOXML convention: the note body starts with the self-reference mark
    const refRun =
      i === 0
        ? `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><${refTag}/></w:r>` +
          '<w:r><w:t xml:space="preserve"> </w:t></w:r>'
        : ''
    const textRun =
      line === '' ? '' : `<w:r><w:t xml:space="preserve">${escapeXmlText(line)}</w:t></w:r>`
    return `<w:p>${refRun}${textRun}</w:p>`
  })
  return `<${entry} w:id="${escapeXmlAttr(note.id)}">${paras.join('')}</${entry}>`
}

/**
 * Regenerate the notes part from the full desired list. Structural entries
 * (separator/continuation) from the original part are kept byte-identical;
 * when there is no original part, standard separators are created.
 * Surgical: existing entries whose text is unchanged keep their original bytes (inline
 * formatting, images, and hyperlinks are preserved); entries with changed text first try
 * an in-paragraph w:t-level patch (formatting still preserved), and only fall back to a
 * plain-text rebuild when patching fails (paragraph count changed, etc.).
 * `newIds` (old id to new id, from noteIdsInReferenceOrder) renumbers the entries, which
 * are then written in their new order; the original XML declaration is kept.
 */
export function buildNotesXml(
  kind: NoteKind,
  notes: NoteInfo[],
  originalXml: string | null,
  newIds?: ReadonlyMap<string, string> | null,
): string {
  const entry = ENTRY[kind]
  let structural = ''
  const originals = new Map<string, { text: string; xml: string }>()
  if (originalXml) {
    const re = new RegExp(
      `<${entry}\\s[^>]*w:type=(?:"[^"]*"|'[^']*')[^>]*>[\\s\\S]*?</${entry}>`,
      'g',
    )
    structural = (originalXml.match(re) ?? []).join('')
    for (const e of noteEntriesOf(originalXml, kind)) originals.set(e.id, e)
  }
  if (!structural) structural = separatorEntries(kind)
  const entries = notes.map((n) => {
    const id = newIds?.get(n.id) ?? n.id
    const orig = originals.get(n.id)
    const xml = !orig
      ? noteEntryXml(kind, { ...n, id })
      : orig.text === n.text
        ? orig.xml
        : (patchParagraphTexts(orig.xml, n.text, { stripFirstParaLeadingSpace: true }) ??
          noteEntryXml(kind, { ...n, id }))
    return { id, xml: id === n.id ? xml : withEntryId(xml, entry, id) }
  })
  if (newIds) entries.sort((a, b) => Number(a.id) - Number(b.id))
  const declaration =
    /^<\?xml[^>]*\?>\s*/.exec(originalXml ?? '')?.[0] ??
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  return (
    declaration +
    `<${ROOT[kind]} ${rootAttributes(originalXml, ROOT[kind], NOTE_NS)}>${structural}${entries.map((e) => e.xml).join('')}</${ROOT[kind]}>`
  )
}

/** the entry's opening tag with its w:id set to `id` */
function withEntryId(xml: string, entry: string, id: string): string {
  return xml.replace(
    new RegExp(`^(<${entry}\\b[^>]*?\\bw:id=)(?:"[^"]*"|'[^']*')`),
    (_m, head: string) => `${head}"${escapeXmlAttr(id)}"`,
  )
}

/**
 * LibreOffice pairs each footnote or endnote reference with the note of the same rank by
 * id, not with the note of that id: a note inserted before older ones (and given the next
 * free id) showed an older note's text. This returns new ids that follow the references in
 * `documentXml` (unreferenced notes last), numbered after the structural entries (Word's
 * separators are -1 and 0, so notes start at 1), or null when the ids already follow them
 * (docs/spec/docs-source-roundtrip.md, Writer hygiene).
 */
export function noteIdsInReferenceOrder(
  kind: NoteKind,
  notes: NoteInfo[],
  documentXml: string,
  originalXml: string | null,
): Map<string, string> | null {
  const ids = notes.map((n) => n.id)
  if (ids.some((id) => !/^-?\d+$/.test(id)) || new Set(ids).size !== ids.length) return null
  const known = new Set(ids)
  const referenced: string[] = []
  const seen = new Set<string>()
  const refRe = new RegExp(`<w:${kind}Reference\\b[^>]*?\\bw:id=(?:"([^"]*)"|'([^']*)')`, 'g')
  for (const m of documentXml.matchAll(refRe)) {
    const id = m[1] ?? m[2]
    if (known.has(id) && !seen.has(id)) {
      seen.add(id)
      referenced.push(id)
    }
  }
  const byNumber = (a: string, b: string) => Number(a) - Number(b)
  const wanted = [...referenced, ...ids.filter((id) => !seen.has(id)).sort(byNumber)]
  const ranked = [...ids].sort(byNumber)
  if (wanted.every((id, i) => id === ranked[i])) return null
  let base = 0
  const structuralRe = new RegExp(`<${ENTRY[kind]}\\s[^>]*w:type=[^>]*>`, 'g')
  for (const tag of originalXml?.match(structuralRe) ?? []) {
    const id = /w:id=(?:"(-?\d+)"|'(-?\d+)')/.exec(tag)
    if (id) base = Math.max(base, Number(id[1] ?? id[2]))
  }
  return new Map(wanted.map((id, i) => [id, String(base + 1 + i)]))
}

/** the notes are the part's own entries, in order and with the same text: nothing to write */
export function notesUnchanged(kind: NoteKind, notes: NoteInfo[], originalXml: string): boolean {
  const entries = noteEntriesOf(originalXml, kind)
  return (
    entries.length === notes.length &&
    entries.every((e, i) => e.id === notes[i].id && e.text === notes[i].text)
  )
}

/** Rewrite the ids of the `kind` references in `xml` (old id to new id). */
export function renumberNoteReferences(
  xml: string,
  kind: NoteKind,
  newIds: ReadonlyMap<string, string>,
): string {
  return xml.replace(
    new RegExp(`(<w:${kind}Reference\\b[^>]*?\\bw:id=)(?:"([^"]*)"|'([^']*)')`, 'g'),
    (whole, head: string, dq?: string, sq?: string) => {
      const id = newIds.get(dq ?? sq ?? '')
      return id === undefined ? whole : `${head}"${id}"`
    },
  )
}

/** next free numeric note id (separator ids -1/0 and existing notes considered) */
export function nextNoteId(notes: NoteInfo[]): string {
  let max = 0
  for (const note of notes) {
    const n = parseInt(note.id, 10)
    if (Number.isFinite(n)) max = Math.max(max, n)
  }
  return String(max + 1)
}
