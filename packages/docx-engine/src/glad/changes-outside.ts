// SPDX-License-Identifier: Apache-2.0
// The tracked changes of a file the editor does not list: outside the body, and in what the body
// holds as a whole (docs-word-fidelity.md, 10).
import type JSZip from 'jszip'
import { xmlSegments } from '../generate'
import {
  applyTrackedChangesXml,
  countTrackedChangesXml,
  resolvePropChangeXml,
  type RevisionXmlMode,
} from '../revision-xml'
import { readParagraphRevision, setMarkRevisions } from './block-revision-xml'
import { firstElement } from './values'

const PLACES =
  /^word\/(?:(header|footer)[^/]*|(footnotes|endnotes|comments|styles|numbering)\d*|glossary\/(document))\.xml$/

export function placeOf(path: string): string | null {
  const part = PLACES.exec(path)
  return part && (part[1] ?? part[2] ?? 'building blocks')
}

/**
 * How many tracked changes the file holds outside the body, by place: its headers, notes, comments,
 * style definitions. The editor lists none.
 */
export async function changesOutsideBody(
  zip: JSZip,
): Promise<{ changesOutsideBody?: Record<string, number> }> {
  const out: Record<string, number> = {}
  for (const file of Object.values(zip.files)) {
    const place = placeOf(file.name)
    const n = place ? countChanges(await file.async('string')) : 0
    if (n) out[place!] = (out[place!] ?? 0) + n
  }
  return Object.keys(out).length ? { changesOutsideBody: out } : {}
}

/** Rejecting one of these would drop the record without bringing the old state back. */
const NO_WAY_BACK = /<w:(?:cellMerge|numberingChange)\b/

export function settleXml(xml: string, mode: RevisionXmlMode): string {
  if (mode === 'reject' && NO_WAY_BACK.test(xml)) return xml
  return countTrackedChangesXml(xml) ? applyTrackedChangesXml(xml, mode).xml : xml
}

/** the XML with each outermost `tag` changed */
function within(xml: string, tag: string, change: (part: string, start: number) => string): string {
  let at = 0
  const out = xmlSegments(xml, tag, 0, xml.length).map(({ start, end }) => {
    const between = xml.slice(at, start)
    at = end
    return between + change(xml.slice(start, end), start)
  })
  return out.join('') + xml.slice(at)
}

/** The changes in the XML, those of a text box once: its older copy for readers without the new one
 *  (mc:Fallback) repeats them. */
export function countChanges(xml: string): number {
  const all = countTrackedChangesXml(xml)
  if (!all || !xml.includes('<mc:Fallback')) return all
  return countTrackedChangesXml(within(xml, 'mc:Fallback', () => '')) || all
}

const IN_BODY = [
  ['w:tblGrid', 'w:tblGridChange'],
  ['w:tblPrEx', 'w:tblPrExChange'],
  ['w:sectPr', 'w:sectPrChange'],
] as const

/**
 * A paragraph the editor holds as a whole, as one with a text box, without the changes of its own
 * text and properties. A mark that goes would join two blocks: that one stays.
 */
function settleHolder(xml: string, mode: RevisionXmlMode): string {
  // tracked as a whole: the editor lists it
  if (!countTrackedChangesXml(xml) || readParagraphRevision(xml)) return xml
  const pPr = /^<w:p(?:\s[^>]*)?>\s*<w:pPr[\s>]/.test(xml) ? firstElement(xml, 'w:pPr') : ''
  const at = pPr ? xml.indexOf(pPr) : xml.indexOf('>') + 1
  const settled = ['w:pPrChange', 'w:rPrChange'].reduce(
    (props, change) => resolvePropChangeXml(props, change, mode),
    pPr,
  )
  const props = setMarkRevisions(settled, mode === 'accept' ? { ins: null } : { del: null })
  return xml.slice(0, at) + props + settleXml(xml.slice(at + pPr.length), mode)
}

/** Text boxes, the paragraphs that hold one and nested tables whole; of the body itself, sections,
 *  column grids and row exceptions. */
export function settleInBody(
  xml: string,
  mode: RevisionXmlMode,
  kept = '',
  /** the other paragraphs the editor holds as a whole */
  whole: ReadonlySet<string> = new Set(),
): string {
  const settle = (part: string) => settleXml(part, mode)
  let out = within(xml, 'w:txbxContent', settle)
  if (whole.size || out.includes('<w:txbxContent')) {
    // the paragraphs of a cell are the editor's
    const tables = xmlSegments(out, 'w:tbl', 0, out.length)
    const inTable = (at: number) => tables.some(({ start, end }) => start < at && at < end)
    const isWhole = (part: string) => part.includes('<w:txbxContent') || whole.has(part)
    out = within(out, 'w:p', (part, at) =>
      isWhole(part) && !inTable(at) ? settleHolder(part, mode) : part,
    )
  }
  out = within(out, 'w:tbl', (table) => {
    const start = table.indexOf('>') + 1
    return table.slice(0, start) + within(table.slice(start), 'w:tbl', settle)
  })
  for (const [holder, change] of IN_BODY)
    if (!(holder === 'w:sectPr' && kept.includes('sections')))
      out = within(out, holder, (part) => resolvePropChangeXml(part, change, mode))
  return out
}
