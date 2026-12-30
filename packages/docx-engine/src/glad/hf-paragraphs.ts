// SPDX-License-Identifier: Apache-2.0
// The paragraphs of a header or footer part between its model and its bytes
// (docs/spec/docs-source-roundtrip.md, Save fidelity).
import { inlineRunsXml, mergePPrFormat, splitXmlChildren } from '../generate'
import { rawPPrOf } from '../parse-props'
import {
  PAGE_MARK,
  SECTION_PAGES_MARK,
  TOTAL_PAGES_MARK,
  type HfParagraph,
  type Run,
} from '../types'
import { attrsOf, type XNode } from '../xml-utils'
import type { InlineSdt } from './model'
import { editedParagraph, isReadAs, itemsOf, partsOf } from './paragraph-merge'
import { RUN_PICTURES } from './picture-runs'
import { firstElement } from './values'

type Range = { start: number; end: number }

/** what makes Word put a content control's old text back */
const BINDINGS = /<w(?:15)?:(?:dataBinding|showingPlcHdr)\b[^>]*\/>/g

/**
 * The part's own paragraphs, also those in content controls: the reader (parse.ts) and the
 * save (patch.ts) both number them here, on the part's XML as it is (`HfParagraph.source`).
 * `bindings`: the BINDINGS of the controls around the paragraph.
 */
export function hfPartParagraphs(partXml: string) {
  const out: (Range & { bindings: Range[] })[] = []
  const visit = (start: number, end: number, outer: Range[]) => {
    let at = start
    for (const child of splitXmlChildren(partXml.slice(start, end))) {
      at = partXml.indexOf(child.xml, at)
      const next = at + child.xml.length
      if (child.name === 'w:p') out.push({ start: at, end: next, bindings: outer })
      const content = child.name === 'w:sdt' ? firstElement(child.xml, 'w:sdtContent') : ''
      if (content.endsWith('</w:sdtContent>')) {
        const from = partXml.indexOf(content, at)
        const own = partXml.slice(at, from).matchAll(BINDINGS)
        const bindings = [...own].map((m) => ({
          start: at + m.index,
          end: at + m.index + m[0].length,
        }))
        visit(partXml.indexOf('>', from) + 1, from + content.lastIndexOf('</'), [
          ...outer,
          ...bindings,
        ])
      }
      at = next
    }
  }
  const open = /<w:(hdr|ftr)\b[^>]*>/.exec(partXml)
  const close = open ? partXml.lastIndexOf(`</w:${open[1]}>`) : -1
  if (open && close >= 0) visit(open.index + open[0].length, close, [])
  return out
}

/** carries a paragraph's number through the reading of the part, never written */
const SOURCE = 'hfSource'

/** the part's XML with each of its paragraphs numbered, for hfSourceOf */
export function numberHfParagraphs(partXml: string): string {
  let out = partXml
  for (const [i, { start }] of [...hfPartParagraphs(partXml).entries()].reverse())
    out = `${out.slice(0, start)}<w:p ${SOURCE}="${i}"${out.slice(start + '<w:p'.length)}`
  return out
}

export function hfSourceOf(pNode: XNode): Pick<HfParagraph, 'source'> {
  const number = attrsOf(pNode)[SOURCE]
  return number === undefined ? {} : { source: Number(number) }
}

/** `paras`, read from `partXml`, with those an edit cannot write marked */
export function lockHfParagraphs(partXml: string, paras: HfParagraph[]): HfParagraph[] {
  const sources = hfPartParagraphs(partXml)
  for (const para of paras) {
    const own = sources[para.source ?? -1]
    if (own && !canRewriteHfPara(partXml.slice(own.start, own.end), para)) para.locked = true
  }
  if (/SECTIONPAGES/i.test(partXml)) {
    const results = pageResults(partXml).filter(([name]) => name === 'SECTIONPAGES')
    let i = 0
    for (const p of paras) {
      for (const run of [...p.runs, ...(p.cells ?? []).flatMap((c) => c.paras.flat())]) {
        if (run.text.includes(SECTION_PAGES_MARK))
          run.sectionPagesResult = run.text.replaceAll(
            SECTION_PAGES_MARK,
            () => results[i++]?.[1] ?? '',
          )
      }
    }
  }
  return paras
}

/** whether `xml` holds a picture, a shape or an object */
export const holdsPicture = (xml: string) => PICTURE.test(xml)
const PICTURE = new RegExp(`<(?:${[...RUN_PICTURES].join('|')})[\\s/>]`)

/**
 * Whether an edit of the line can write its paragraph without losing or doubling content: not
 * part of a field over several paragraphs, nor one with a picture in a field or with a picture
 * whose text the line does not have piece by piece.
 */
function canRewriteHfPara(pXml: string, model: HfParagraph): boolean {
  let depth = 0
  for (const { key, xml } of itemsOf(partsOf(pXml)[2])) {
    if (key === 'w:fldCharbegin') depth++
    if (key === 'w:fldCharend') depth--
    if (depth < 0 || (depth > 0 && holdsPicture(xml))) return false
  }
  if (depth) return false
  return !holdsPicture(pXml) || isReadAs(pXml, lineWriter(pXml, model, model, {})(model))
}

/** the runs with every page mark (and, for `typed`, the first '#') a field in that run's format */
function withPageFields(runs: Run[], results: Results, typed: () => boolean): Run[] {
  return runs.flatMap((run) =>
    run.text
      .split(new RegExp(`([${PAGE_MARK}${TOTAL_PAGES_MARK}${SECTION_PAGES_MARK}#])`))
      .reduce<Run[]>((out, piece) => {
        const instr =
          piece === TOTAL_PAGES_MARK
            ? 'NUMPAGES'
            : piece === SECTION_PAGES_MARK
              ? 'SECTIONPAGES'
              : piece === PAGE_MARK || (piece === '#' && typed())
                ? 'PAGE'
                : null
        if (instr) out.push({ ...run, text: results[instr] ?? '', instrField: instr })
        else if (piece) {
          const last = out.at(-1)
          if (last && last.instrField === run.instrField && last.text !== '')
            out[out.length - 1] = { ...last, text: last.text + piece }
          else out.push({ ...run, text: piece })
        } else if (run.text === '') out.push(run)
        return out
      }, []),
  )
}

/** what the page fields show, by field */
export type Results = Readonly<Record<string, string>>

const PLAIN_FIELD_RUNS =
  /<w:r><w:fldChar w:fldCharType="begin"\/><\/w:r><w:r><w:instrText[^>]*> (?:PAGE|NUMPAGES|SECTIONPAGES) <\/w:instrText><\/w:r><w:r><w:fldChar w:fldCharType="separate"\/><\/w:r><w:r>(<w:rPr>(?:(?!<w:rPrChange)[^])*?<\/w:rPr>)<w:t\b[^>]*>[^<]*<\/w:t><\/w:r><w:r><w:fldChar w:fldCharType="end"\/><\/w:r>/g

/**
 * A line's runs as XML. Every run of a page field has the format of its result: LibreOffice
 * shows the number in the format of the field's first run, and so does Word once it counts anew.
 */
export const lineRunsXml = (line: HfParagraph, results: Results, typed = () => false) =>
  inlineRunsXml([
    ...(line.anchors ?? []),
    ...withPageFields(withoutStaleBindings(line.runs), results, typed),
  ]).replace(PLAIN_FIELD_RUNS, (field, rPr: string) =>
    field.replace(/<w:r>(?!<w:rPr>)/g, () => `<w:r>${rPr}`),
  )

const PAGE_FIELD =
  /(?:w:instr="|<w:instrText\b[^>]*>)\s*(PAGE|NUMPAGES|SECTIONPAGES)\b([^]*?)(?:<w:fldChar\b[^>]*"end"|<\/w:fldSimple>)/gi

function pageResults(pXml: string) {
  return [...pXml.matchAll(PAGE_FIELD)].map(([, name, rest]): [string, string] => [
    name!.toUpperCase(),
    [...rest!.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)/g)].map((t) => t[1]).join(''),
  ])
}

/** writes `line`, or the `model` it was opened as, with the properties of its paragraph `pXml` */
function lineWriter(pXml: string, model: HfParagraph, line: HfParagraph, results: Results) {
  const raw = rawPPrOf(pXml) ?? '<w:pPr/>'
  // a number the file has stays until Word counts again
  const own = pageResults(pXml)
  const shown = { ...results, ...Object.fromEntries(own.reverse()) }
  // the writer puts anchored pictures first: unchanged ones stay where the file has them
  const same = JSON.stringify(line.anchors) === JSON.stringify(model.anchors)
  return (para: HfParagraph, typed?: () => boolean) =>
    `<w:p>${mergePPrFormat(raw, para, model)}${lineRunsXml(same ? { ...para, anchors: undefined } : para, shown, typed)}</w:p>`
}

/** the paragraph `pXml`, opened as `model`, with the edits of `line` (docs-source-roundtrip.md, An edited paragraph) */
export function editedLine(
  pXml: string,
  model: HfParagraph,
  line: HfParagraph,
  results: Results,
  typed?: () => boolean,
): string {
  const write = lineWriter(pXml, model, line, results)
  return editedParagraph(pXml, write(model), write(line, typed))
}

/** the lines, each content control's id only in the first line that holds a part of it */
export function withIdsOnce(lines: HfParagraph[]): HfParagraph[] {
  const before = new Set<number>()
  return lines.map((line) => {
    const own = new Set<number>()
    const once = (sdt: InlineSdt): InlineSdt => {
      own.add(sdt.key)
      const parent = sdt.parent && once(sdt.parent)
      const pr = before.has(sdt.key) ? sdt.pr.replace(/<w:id\b[^>]*\/>/g, '') : sdt.pr
      return { ...sdt, pr, ...(parent ? { parent } : {}) }
    }
    const runs = line.runs.map((run) => (run.sdt ? { ...run, sdt: once(run.sdt) } : run))
    for (const key of own) before.add(key)
    return own.size ? { ...line, runs } : line
  })
}

const textOf = (runs: readonly Run[]) => runs.map((r) => r.text).join('')

/** a line's `runs`, each content control in them unbound once its text is not the one it was read with */
function withoutStaleBindings(runs: Run[]): Run[] {
  const unbind = (sdt: InlineSdt): InlineSdt => {
    const within = runs.map((run) => {
      let at = run.sdt
      while (at && at.key !== sdt.key) at = at.parent
      return !!at
    })
    // from its first run to its last: a field put between two halves of its text is a change too
    const held = textOf(runs.slice(within.indexOf(true), within.lastIndexOf(true) + 1))
    return {
      ...sdt,
      ...(held !== sdt.text ? { pr: sdt.pr.replace(BINDINGS, '') } : {}),
      ...(sdt.parent ? { parent: unbind(sdt.parent) } : {}),
    }
  }
  return runs.map((run) => (run.sdt ? { ...run, sdt: unbind(run.sdt) } : run))
}
