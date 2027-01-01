// SPDX-License-Identifier: Apache-2.0
// What the reader asks of a paragraph besides its text (docs/spec/docs-source-roundtrip.md).
import { IMAGE_RUN_CHILDREN } from '../parse-props'
import { vmlShapeSvg } from '../parse-vml'
import { onOffOf } from '../parse-xml-text'
import type { RevisionInfo, Run, TableParagraph } from '../types'
import { attrsOf, childrenOf, findChild, nameOf, serializeXNode, type XNode } from '../xml-utils'
import { controlLock, lockedAmong, type ControlLock } from './control-locks'
import { holdsParagraphs, isRepeatingItem } from './inline-sdt'
import { vmlLinePicture } from './vml-line'

/** a tracked change around content of the paragraph; one inside an equation is the equation's own */
export function tracksEquations(xml: string): boolean {
  const around = xml.replace(/<m:oMath(?=[\s>])[\s\S]*?<\/m:oMath>/g, '')
  // a paragraph mark's own w:ins or w:del is empty
  return /<w:(?:ins|del|moveFrom|moveTo)\s(?:[^>]*[^/>])?>/.test(around)
}

/** The mark of a paragraph is hidden, by itself (a style separator among these) or by its style.
 *  Word 2024 does not join one that holds a drawing to the next paragraph (tdf119800). */
export function marksRunOn(pPr: XNode | undefined, hiddenByStyle: boolean, xml: string) {
  const rPr = pPr && findChild(pPr, 'w:rPr')
  const hidden = (rPr && onOffOf(rPr, 'w:vanish')) ?? hiddenByStyle
  return hidden && !/<w:(?:drawing|pict|object)\b/.test(xml) ? { runsOn: true as const } : {}
}

/** The tracked insertion and deletion of a paragraph's mark, a move among them. */
export function paraMarkChanges(pPr: XNode | undefined) {
  const paraMarkIns = paraMarkChange(pPr, 'w:ins', 'w:moveTo')
  const paraMarkDel = paraMarkChange(pPr, 'w:del', 'w:moveFrom')
  return { ...(paraMarkIns && { paraMarkIns }), ...(paraMarkDel && { paraMarkDel }) }
}

function paraMarkChange(pPr: XNode | undefined, tag: string, move: string) {
  const pRPr = pPr ? findChild(pPr, 'w:rPr') : undefined
  const changed = pRPr && findChild(pRPr, tag)
  const el = changed ?? (pRPr && findChild(pRPr, move))
  if (!el) return undefined
  const {
    'w:author': author = '',
    'w:date': date,
    'w:id': id,
    'w16du:dateUtc': dateUtc,
  } = attrsOf(el)
  return {
    author,
    ...(date ? { date } : {}),
    ...(dateUtc ? { dateUtc } : {}),
    ...(id ? { id } : {}),
    // as a body paragraph's mark: it does not say which move it goes with
    ...(changed ? {} : { move: '' }),
  } satisfies RevisionInfo
}

/**
 * The drawing child of a single-drawing run part (w:drawing, w:pict, w:object,
 * or an mc:AlternateContent whose choice holds one) that has content;
 * `first` when it precedes the run's text.
 */
function unseenDrawing(rNode: XNode): { node: XNode; first: boolean } | null {
  const kids = childrenOf(rNode).filter((c) => nameOf(c) !== 'w:rPr')
  const at = kids.findIndex((c) => {
    const name = nameOf(c) ?? ''
    // an empty w:pict (Word leaves them beside symbols) holds nothing to keep
    if (name !== 'mc:AlternateContent')
      return IMAGE_RUN_CHILDREN.has(name) && childrenOf(c).length > 0
    const choice = findChild(c, 'mc:Choice')
    return (
      !!choice &&
      ['w:drawing', 'w:pict', 'w:object'].some((tag) => findChild(choice, tag) !== undefined)
    )
  })
  if (at < 0) return null
  return { node: kids[at]!, first: at === 0 && kids.length > 1 }
}

/** a text-less shape in the line, drawn from the VML twin Word writes beside it */
function inlineShapePicture(xml: string): Partial<NonNullable<Run['image']>> {
  const twin = /<mc:Fallback>\s*(<w:pict[\s>][\s\S]*?<\/w:pict>)/.exec(xml)?.[1]
  const inline = /<mc:Choice\b[^>]*>\s*<w:drawing>\s*<wp:inline[\s>]/.test(xml)
  const shape =
    twin && inline && !/<wp:docPr\b[^>]*\bhidden="(?:1|true)"/.test(xml) && vmlShapeSvg(twin)
  if (!shape) return {}
  return { dataUrl: shape.dataUrl, widthPx: shape.widthPx, heightPx: shape.heightPx }
}

/**
 * The runs of one w:r, read as `run`, in the file's order. A drawing the run model does not
 * show (an anchored text-less shape, a chart, a floating VML shape) rides along unseen in an image run
 * without a picture, so an edited paragraph saves it back at its position. Text and a picture
 * in one w:r are two runs, as the editor hands them back (a save without edits keeps the
 * paragraph).
 */
export function runPieces(
  run: Run | null,
  rNode: XNode,
  link: Run['link'] | undefined,
  keepDrawings: boolean,
): Run[] {
  // an equation object is in the run's own math (oleXml)
  const unseen = keepDrawings && !run?.image && !run?.math ? unseenDrawing(rNode) : null
  if (unseen) {
    const rPr = findChild(rNode, 'w:rPr')
    const xml = serializeXNode(unseen.node)
    const drawing: Run = {
      text: '',
      ...(rPr ? { rawRPr: serializeXNode(rPr) } : {}),
      ...(link ? { link } : {}),
      image: { dataUrl: '', xml, ...(vmlLinePicture(unseen.node) ?? inlineShapePicture(xml)) },
    }
    if (!run) return [drawing]
    return unseen.first ? [drawing, run] : [run, drawing]
  }
  if (!run?.image || run.text === '') return run ? [run] : []
  const { image, ...textRun } = run
  const pictureRun: Run = { ...textRun, text: '', image }
  const kids = childrenOf(rNode).map((c) => nameOf(c) ?? '')
  const pictureFirst = kids.findIndex((k) => IMAGE_RUN_CHILDREN.has(k)) < kids.indexOf('w:t')
  return pictureFirst ? [pictureRun, textRun] : [textRun, pictureRun]
}

/** the innermost block content control around each paragraph of a cell (nested tables keep theirs) */
export function cellParaControls(tc: XNode): Map<XNode, NonNullable<TableParagraph['control']>> {
  const out = new Map<XNode, NonNullable<TableParagraph['control']>>()
  let groups = 0
  const visit = (
    node: XNode,
    control?: NonNullable<TableParagraph['control']>,
    holds = false,
    around: ControlLock[] = [],
  ): void => {
    // text nodes (indentation) have no element name
    const kids = childrenOf(node).filter((child) => nameOf(child) !== undefined)
    kids.forEach((child, i) => {
      const name = nameOf(child)
      if (name === 'w:p') {
        // where Enter's new paragraphs go (generate.ts, patchCellXml)
        if (control)
          out.set(child, {
            ...control,
            ...(i === 0 ? { first: true as const } : {}),
            ...(i === kids.length - 1 && !holds ? { last: true as const } : {}),
          })
      } else if (name === 'w:sdt') {
        const content = findChild(child, 'w:sdtContent')
        if (!content) return
        const sdtPr = findChild(child, 'w:sdtPr')
        const prXml = sdtPr ? serializeXNode(sdtPr) : ''
        const own = controlLock(prXml)
        const levels = [...around, own]
        const item = isRepeatingItem(prXml) ? { item: true as const } : {}
        const inner = { alias: own.name, group: groups++, ...item, ...lockedAmong(levels) }
        visit(content, inner, holdsParagraphs(prXml), levels)
      }
    })
  }
  visit(tc)
  return out
}
