// SPDX-License-Identifier: Apache-2.0
// The paragraphs of a header or footer part between its model and its bytes
// (docs/spec/docs-source-roundtrip.md, Save fidelity).
import { splitXmlChildren } from '../generate'
import { hfContentFromXml } from '../parse'
import type { HfParagraph, Run } from '../types'
import { attrsOf, serializeXNode, xmlParser, type XNode } from '../xml-utils'
import type { InlineSdt } from './model'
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
  return paras
}

/** stands for hidden child n while the paragraph is read again: private-use, as PAGE_MARK */
const SLOT = /\uE00E(\d+)\uE00F/

const textOf = (runs: readonly Run[]) => runs.map((r) => r.text).join('')

/** the run children `model` does not show (RUN_PICTURES, also an emoji's), each with its place in the text; `text` is the rest */
function hiddenOf(pXml: string, model: HfParagraph) {
  const shown = [...model.runs, ...(model.anchors ?? [])].flatMap((r) => r.image?.xml || [])
  const isShown = (xml: string) => {
    if (!shown.length) return false
    const own = (xmlParser.parse(xml) as XNode[]).map(serializeXNode).join('')
    return shown.some((picture) => own.includes(picture))
  }
  const xmls: string[] = []
  let marked = ''
  let rest = pXml
  for (let run = firstElement(rest, 'w:r'); run; run = firstElement(rest, 'w:r')) {
    const at = rest.indexOf(run)
    let out = run
    for (const child of splitXmlChildren(run.replace(/^<[^>]*>|<\/w:r>$/g, '')))
      if (RUN_PICTURES.has(child.name) && !isShown(child.xml))
        out = out.replace(child.xml, () => `<w:t>\uE00E${xmls.push(child.xml) - 1}\uE00F</w:t>`)
    marked += rest.slice(0, at) + out
    rest = rest.slice(at + run.length)
  }
  if (!xmls.length) return null
  const part = `<w:hdr>${marked}${rest}</w:hdr>`
  const read = hfContentFromXml(part, 'header', null, new Map()).paras[0]?.runs ?? []
  const places: { at: number; run: Run }[] = []
  let text = ''
  for (const run of read)
    run.text.split(SLOT).forEach((part, i) => {
      if (i % 2 === 0) text += part
      else {
        const image = { dataUrl: '', xml: xmls[Number(part)]! }
        places.push({ at: text.length, run: { ...run, text: '', image } })
      }
    })
  return { places, text, complete: places.length === xmls.length }
}

/**
 * Whether an edit of the line can write its paragraph without losing or doubling content: not
 * part of a field over several paragraphs, nor one with a drawing outside a run or in a field.
 */
function canRewriteHfPara(pXml: string, model: HfParagraph): boolean {
  let depth = 0
  for (const piece of pXml.split(/(?=w:fldCharType="(?:begin|end)")/)) {
    if (piece.startsWith('w:fldCharType="')) depth += piece.includes('="begin"') ? 1 : -1
    if (depth < 0 || (depth > 0 && /<w:(?:drawing|pict|object)\b/.test(piece))) return false
  }
  if (depth) return false
  const children = splitXmlChildren(pXml.replace(/^<[^>]*>|<\/w:p>$/g, ''))
  if (children.some((c) => RUN_PICTURES.has(c.name))) return false
  const hidden = hiddenOf(pXml, model)
  return !hidden || (hidden.complete && hidden.text === textOf(model.runs))
}

/** keys of a paragraph read alone count anew: never the ones of the part */
const withOwnKeys = (sdt: InlineSdt): InlineSdt => ({
  ...sdt,
  key: -1 - sdt.key,
  text: '',
  ...(sdt.parent ? { parent: withOwnKeys(sdt.parent) } : {}),
})

/** where a place in the old text is in the new one: before or after what was typed */
function movedOffset(at: number, before: string, after: string): number {
  if (at === 0) return 0
  let same = 0
  while (same < before.length && before[same] === after[same]) same++
  const moved =
    at < before.length && at <= same ? at : Math.max(same, after.length - (before.length - at))
  // never between the halves of an emoji
  return /[\uDC00-\uDFFF]/.test(after[moved] ?? '') ? moved - 1 : moved
}

/** `runs` with `extra` after `at` characters; a field's result is not cut in two */
function withRunAt(runs: readonly Run[], at: number, extra: Run): Run[] {
  let i = 0
  while (i < runs.length && at > 0 && at >= runs[i]!.text.length) at -= runs[i++]!.text.length
  const run = runs[i]
  if (!run || at === 0) return [...runs.slice(0, i), extra, ...runs.slice(i)]
  if (run.instrField !== undefined || run.refField || run.fldSimple || run.fldCodeXml)
    return [...runs.slice(0, i + 1), extra, ...runs.slice(i + 1)]
  const [head, tail] = [run.text.slice(0, at), run.text.slice(at)].map((text) => ({ ...run, text }))
  return [...runs.slice(0, i), head!, extra, tail!, ...runs.slice(i + 1)]
}

/** `runs`, the new text of the paragraph `pXml` read as `model`, with what the model hides */
export function withHiddenRuns(runs: Run[], pXml: string, model: HfParagraph): Run[] {
  const hidden = hiddenOf(pXml, model)
  // from the last one, so that two at one place keep their order
  return (hidden?.places ?? []).reduceRight((out, { at, run }) => {
    // a control shared with text is the text's
    const sdt =
      run.sdt && (runs.find((r) => r.sdt?.pr === run.sdt!.pr)?.sdt ?? withOwnKeys(run.sdt))
    return withRunAt(out, movedOffset(at, hidden!.text, textOf(runs)), { ...run, sdt })
  }, runs)
}

/** a line's `runs`, each content control in them unbound once its text is not the one it was read with */
export function withoutStaleBindings(runs: Run[]): Run[] {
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
