// SPDX-License-Identifier: Apache-2.0
// A header or footer paragraph with drawings beside text (docs/spec/docs-source-roundtrip.md,
// Save fidelity). The model holds the text only (`HfParagraph.drawingPara`), so a rewrite of
// the paragraph takes the drawings from the original, each at its place in the text.
import { firstElement, splitXmlChildren } from './generate'
import { hfContentFromXml, isHfPictureLine } from './parse'
import type { HfParagraph, HfPartInfo, InlineSdt, Run } from './types'
import { isWatermarkChild } from './watermark'

interface HfPartChild {
  name: string
  xml: string
  /** as HfParagraph's */
  drawingPara?: number
}

export interface HfPartChildren {
  /** the part up to its root element, and the root's start tag */
  before: string
  open: string
  children: HfPartChild[]
  /** the paragraphs with drawings beside text, by `drawingPara` */
  mixed: Map<number, { xml: string; model: HfParagraph }>
}

/** a paragraph the model holds whole */
export const isHfTextPara = (c: HfPartChild) =>
  c.name === 'w:p' && c.drawingPara === undefined && !isWatermarkChild(c)

/** a header or footer part's children; null when it has no root element */
export function hfPartChildren(
  partXml: string,
  kind: 'header' | 'footer',
  parsed?: HfPartInfo,
): HfPartChildren | null {
  const root = kind === 'header' ? 'w:hdr' : 'w:ftr'
  const open = new RegExp(`<${root}[^>]*>`).exec(partXml)?.[0]
  const closeIdx = partXml.lastIndexOf(`</${root}>`)
  if (!open || closeIdx < 0) return null
  const openIdx = partXml.indexOf(open)
  const models = new Map(
    (parsed ?? hfContentFromXml(partXml, kind)).paras
      .filter((p) => p.drawingPara !== undefined)
      .map((p) => [p.drawingPara!, p]),
  )
  const mixed: HfPartChildren['mixed'] = new Map()
  let drawingParas = 0
  const read = (xml: string, inControl: boolean): HfPartChild[] =>
    splitXmlChildren(xml).flatMap((c): HfPartChild[] => {
      if (c.name === 'w:sdt') {
        // the text paragraphs in a content control (Word's page number) are in the model too:
        // the control goes, or its text would be written a second time
        const content = firstElement(c.xml, 'w:sdtContent')
        const inside = read(content.replace(/^<[^>]*>|<\/w:sdtContent>$/g, ''), true)
        const hasText = inside.some((p) => isHfTextPara(p) || mixed.has(p.drawingPara ?? -1))
        return hasText && !isWatermarkChild(c) ? inside : [c]
      }
      // a picture-only line is in the model (parse.ts, isHfPictureLine), outside a control:
      // written from it
      const drawingPara =
        c.name === 'w:p' &&
        /<w:drawing[\s>]|<w:pict[\s>]|<w:object[\s>]/.test(c.xml) &&
        (inControl || !isHfPictureLine(c.xml))
          ? drawingParas++
          : undefined
      const model = models.get(drawingPara ?? -1)
      if (model) mixed.set(drawingPara!, { xml: c.xml, model })
      return [{ ...c, drawingPara }]
    })
  const children = read(partXml.slice(openIdx + open.length, closeIdx), false)
  return { before: partXml.slice(0, openIdx), open, children, mixed }
}

/** what is not in the text model, the outer element first */
const DRAWING_TAGS = ['mc:AlternateContent', 'w:drawing', 'w:pict', 'w:object']
/** stands for drawing n while the paragraph is read again: private-use characters, as PAGE_MARK */
const slot = (n: number) => `\uE00E${n}\uE00F`
const SLOT = /\uE00E(\d+)\uE00F/

/** a run whose text cannot be cut in two: a field's result */
const isWhole = (r: Run) =>
  r.instrField !== undefined ||
  r.refField !== undefined ||
  r.fldSimple !== undefined ||
  !!r.fldCodeXml

const textOf = (runs: readonly Run[]) => runs.map((r) => r.text).join('')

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
  if (at < before.length && at <= same) return at
  return Math.max(same, after.length - (before.length - at))
}

/** `runs` with `picture` after `at` characters */
function withPicture(runs: readonly Run[], at: number, picture: Run): Run[] {
  const out = [...runs]
  let i = 0
  while (i < out.length && at > 0 && at >= out[i]!.text.length) at -= out[i++]!.text.length
  const run = out[i]
  if (!run || at === 0) out.splice(i, 0, picture)
  else if (isWhole(run)) out.splice(i + 1, 0, picture)
  else
    out.splice(i, 1, { ...run, text: run.text.slice(0, at) }, picture, {
      ...run,
      text: run.text.slice(at),
    })
  return out
}

/** `runs`, the new text of the original paragraph `pXml`, with that paragraph's drawings */
export function withOriginalDrawings(
  runs: readonly Run[],
  pXml: string,
  keepWatermark: boolean,
): Run[] {
  const drawings: string[] = []
  let marked = pXml
  for (const tag of DRAWING_TAGS)
    for (let xml = firstElement(marked, tag); xml; xml = firstElement(marked, tag)) {
      marked = marked.replace(xml, () => `<w:t>${slot(drawings.length)}</w:t>`)
      drawings.push(xml)
    }
  const read = hfContentFromXml(`<w:hdr>${marked}</w:hdr>`, 'header').paras[0]?.runs ?? []
  const before = textOf(read).replace(new RegExp(SLOT, 'g'), '')
  const after = textOf(runs)
  const places: { at: number; picture: Run }[] = []
  let at = 0
  for (const run of read) {
    // text, n, text, n, … text
    run.text.split(SLOT).forEach((part, i) => {
      if (i % 2 === 0) {
        at += part.length
        return
      }
      const xml = drawings[Number(part)]!
      drawings[Number(part)] = ''
      // a control shared with text is the text's; the paragraph read alone counts keys anew
      const sdt =
        run.sdt && (runs.find((r) => r.sdt?.pr === run.sdt!.pr)?.sdt ?? withOwnKeys(run.sdt))
      places.push({ at, picture: { ...run, text: '', sdt, image: { dataUrl: '', xml } } })
    })
  }
  // one the reader does not reach (in a field's code) goes to the end
  for (const xml of drawings)
    if (xml) places.push({ at: before.length, picture: { text: '', image: { dataUrl: '', xml } } })
  let out = [...runs]
  // from the last one, so that two at one place keep their order
  for (const { at: old, picture } of places.reverse())
    if (keepWatermark || !isWatermarkChild({ name: 'w:p', xml: picture.image!.xml! }))
      out = withPicture(out, movedOffset(old, before, after), picture)
  return out
}
