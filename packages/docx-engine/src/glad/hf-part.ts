// SPDX-License-Identifier: Apache-2.0
// A header or footer part written from its edited lines: each line in the paragraph it was read
// from, everything the lines do not show left as it is (docs/spec/docs-source-roundtrip.md, Save
// fidelity). Watermarks are upstream's: its save changes them after the lines.
import type JSZip from 'jszip'
import {
  inlineRunsXml,
  mergePPrFormat,
  patchTextboxParas,
  xmlSegments,
  type splitXmlChildren,
} from '../generate'
import { resolveRelationshipTargetPath } from '../parse-package'
import { PAGE_MARK, type HeaderFooter, type HfPartInfo } from '../types'
import { isPictureWatermarkShape, isWatermarkChild, WATERMARK_NS } from '../watermark'
import { escapeXmlAttr } from '../xml-utils'
import { hfTextboxPatches } from './hf-boxes'
import { pairedBookmarks } from './markers'
import {
  editedLine,
  hfPartParagraphs,
  holdsPicture,
  lineRunsXml,
  withIdsOnce,
} from './hf-paragraphs'
import { boxesFound } from './textbox-text'
import { EMPTY_SDT } from './values'

type Kind = 'header' | 'footer'
type XmlChildren = ReturnType<typeof splitXmlChildren>

/**
 * The part's XML. `originalXml` and `read` are the part the lines were read from; without
 * them it is a new part.
 */
export function hfPartXml(
  kind: Kind,
  hf: HeaderFooter,
  originalXml: string | null,
  read?: HfPartInfo,
  pageCount = 1,
): string {
  const root = kind === 'header' ? 'w:hdr' : 'w:ftr'
  // without paragraphs: one centred line, its page number last unless the text places it
  const number = hf.pageNumber && !hf.text.includes(PAGE_MARK) && !hf.text.includes('#')
  const text = hf.text + (number ? (hf.text && ' ') + PAGE_MARK : '')
  const lines = withIdsOnce(hf.paras ?? [{ align: 'center', runs: text ? [{ text }] : [] }])
  const models = new Map(
    (read?.paras ?? []).filter((p) => p.source !== undefined).map((p) => [p.source!, p]),
  )
  const results = {
    PAGE: hf.fieldResults?.page || '1',
    NUMPAGES: String(Math.max(1, Math.round(pageCount))),
    SECTIONPAGES: String(Math.max(1, Math.round(hf.fieldResults?.sectionPages ?? 1))),
  }
  // only when no PAGE_MARK exists does a typed '#' stand in for it (the first one): a '#' in a
  // part that has real marks must stay literal
  const hasPageMark = lines.some((p) =>
    [p.runs, ...(p.cells?.flatMap((c) => c.paras) ?? [])].some((rs) =>
      rs.some((r) => r.text.includes(PAGE_MARK)),
    ),
  )
  let pageEmitted = !hf.pageNumber || hasPageMark
  const typedNumber = () => !pageEmitted && (pageEmitted = true)
  if (originalXml && read && lines.some((para) => para.txbxIndex !== undefined)) {
    const byIndex = hfTextboxPatches(lines, read.paras)
    originalXml =
      byIndex && boxesFound(originalXml, byIndex)
        ? patchTextboxParas(originalXml, { byIndex })
        : null
  }
  const originals = originalXml ? hfPartParagraphs(originalXml) : []
  const bytes = (i: number) => originalXml!.slice(originals[i]!.start, originals[i]!.end)
  const taken = new Set<number>()
  const lastRow = lines.map((p) => !!p.cells).lastIndexOf(true)
  /** the lines in the model's order, each with the original paragraph it is written in */
  const content: { xml: string; source?: number; below?: boolean }[] = lines
    // table rows and box contents are already in the original w:tbl or drawing kept below
    .filter(
      (para) => !para.cells && !(originalXml && (para.boxAnchored || para.txbxIndex !== undefined)),
    )
    .map((para) => {
      // the line's own paragraph with the edit in it. A line split in two has it once.
      const own = para.source ?? -1
      const model = originals[own] && !taken.has(own) ? models.get(own) : undefined
      if (model) {
        taken.add(own)
        const numbers = !pageEmitted && para.runs.some((r) => r.text.includes('#'))
        const same = !numbers && JSON.stringify(para) === JSON.stringify(model)
        if (same || model.locked) return { xml: bytes(own), source: own }
        return { xml: editedLine(bytes(own), model, para, results, typedNumber), source: own }
      }
      // the parsed format, not just w:jc: hand-building it here dropped w:bidi and wrote the
      // visual align back as the logical one, flipping RTL headers to LTR
      const pPr = mergePPrFormat(
        para.styleId
          ? `<w:pPr><w:pStyle w:val="${escapeXmlAttr(para.styleId)}"/></w:pPr>`
          : '<w:pPr/>',
        para,
      )
      // A split heading still belongs to its source above the table.
      const below = para.source === undefined && lastRow >= 0 && lines.indexOf(para) > lastRow
      return { below, xml: `<w:p>${pPr}${lineRunsXml(para, results, typedNumber)}</w:p>` }
    })
  if (!pageEmitted) {
    const field = inlineRunsXml([{ text: results.PAGE, instrField: 'PAGE' }])
    content.push({ xml: `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${field}</w:p>` })
  }
  const open = originalXml ? new RegExp(`<${root}[^>]*>`).exec(originalXml) : null
  if (!originalXml || !open || !originalXml.includes(`</${root}>`))
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      `<${root} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"` +
      ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"' +
      `${WATERMARK_NS}>${content.map((p) => p.xml).join('') || '<w:p/>'}</${root}>`
    )

  // Only paragraphs are replaced, each where it was; tables, controls and every paragraph
  // without a line keep their bytes. Lines go in the model's order: moved ones fill the places
  // of the paragraphs they came from, a new one follows the line before it, and those above a
  // table that begins the part go to its start.
  const slots = content.flatMap((p) => p.source ?? []).sort((a, b) => a - b)
  const written = new Map<number | undefined, string>(slots.map((i) => [i, '']))
  const top = lines.find((para) => para.cells || models.has(para.source ?? -1))
  let slot = top?.cells && !lines[0]!.cells ? undefined : (slots[0] ?? models.keys().next().value)
  let next = 0
  for (const { xml, source, below } of content) {
    if (below && next === slots.length) slot = originals.length
    if (source !== undefined) slot = slots[next++]
    written.set(slot, (written.get(slot) ?? '') + xml)
  }
  const edits: { start: number; end: number; xml: string }[] = []
  originals.forEach((p, i) => {
    const model = models.get(i)
    let xml = written.get(i) ?? ''
    if (!slots.includes(i)) {
      if (!model || model.lineOnly || model.locked) xml += bytes(i)
      else {
        // its text was deleted; what the model does not show was not there to delete
        const left = editedLine(bytes(i), model, { ...model, runs: [], anchors: [] }, results)
        if (holdsPicture(left)) xml += left
      }
    }
    if (xml === bytes(i)) return
    // Word would put the old text back into a bound control
    for (const binding of p.bindings)
      if (!edits.some((e) => e.start === binding.start)) edits.push({ ...binding, xml: '' })
    edits.push({ start: p.start, end: p.end, xml })
  })
  let inner = ''
  let at = open.index + open[0].length
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    inner += originalXml.slice(at, edit.start) + edit.xml
    at = edit.end
  }
  const end = originalXml.lastIndexOf(`</${root}>`)
  inner +=
    originalXml.slice(at, end) + (written.get(originals.length) ?? '') + originalXml.slice(end)
  for (let prev = ''; edits.length && prev !== inner;)
    [prev, inner] = [inner, inner.replace(EMPTY_SDT, '')]
  let lead = written.get(undefined) ?? ''
  // a part needs one block
  if (!lead && /^\s*<\/w:(?:hdr|ftr)>/.test(inner)) lead = '<w:p/>'
  return pairedBookmarks(originalXml.slice(0, open.index) + open[0] + lead + inner, originalXml)
}

/**
 * A header's blocks without its watermark: a paragraph that holds text or a picture beside it
 * stays with those, and `alone` says that nothing else goes in the part, which needs a block.
 */
export function withoutWatermark(blocks: XmlChildren, alone: boolean): XmlChildren {
  const kept = blocks.flatMap((block) => {
    if (!isWatermarkChild(block)) return [block]
    if (block.name !== 'w:p') return []
    const xml = xmlSegments(block.xml, 'w:r', 0, block.xml.length).reduceRight((out, run) => {
      const runXml = out.slice(run.start, run.end)
      const isMark = runXml.includes('<v:textpath') || isPictureWatermarkShape(runXml)
      return isMark ? out.slice(0, run.start) + out.slice(run.end) : out
    }, block.xml)
    return /<w:(?:t|drawing|pict|object|instrText|fldSimple)\b/.test(xml) ? [{ ...block, xml }] : []
  })
  return kept.length || !alone ? kept : [{ name: 'w:p', xml: '<w:p/>' }]
}

/**
 * What a new part starts from. One made by switching Link to Previous off (`hf.sourcePart`) is
 * a copy: that part's XML, and its relationships put into `rels`, so its pictures and tables
 * survive as in Word.
 */
export async function hfPartCopy(
  hf: HeaderFooter,
  newPath: string,
  save: {
    zip: JSZip
    docPath: string
    relTargets: ReadonlyMap<string, string>
    rels: Map<string, string>
    hfParts?: Record<string, HfPartInfo>
  },
): Promise<{ xml: string | null; read?: HfPartInfo }> {
  const target = hf.sourcePart ? save.relTargets.get(hf.sourcePart) : undefined
  const path = target ? resolveRelationshipTargetPath(save.docPath, target) : null
  const file = path ? save.zip.file(path) : null
  if (!path || !file) return { xml: null }
  const relsOf = (part: string) => part.replace(/([^/]+)$/, '_rels/$1.rels')
  const rels = save.zip.file(relsOf(path))
  if (rels) save.rels.set(relsOf(newPath), await rels.async('string'))
  return { xml: await file.async('string'), read: save.hfParts?.[hf.sourcePart!] }
}
