// SPDX-License-Identifier: Apache-2.0
// The paragraph's own text beside a chart or SmartArt: Word lays it out as the paragraph's
// lines while the drawing sits at its anchor (docs/spec/docs-word-fidelity.md, 1).
import { strayAnchorLine, strayParaRuns } from '../parse'
import { drawingAnchorMeta, topLevelDrawings } from '../parse-drawing-geometry'
import { tagAttr } from '../parse-fields'
import { stripTextboxes } from '../parse-props'
import { plainText } from '../parse-xml-text'
import type { Block, SectionSettings } from '../types'
import { placeAnchoredDrawing } from './drawing-side-wrap'
import type { AnchorPlacement } from './model'

type Reader = Parameters<typeof strayParaRuns>[1]

const textOf = (xml: string): string => plainText(stripTextboxes(xml)).trim()

/** one anchored chart beside plain text: the text is the paragraph's, not a caption under it */
export function textBesideChart(xml: string): boolean {
  const frags = topLevelDrawings(xml)
  return frags.length === 1 && !!drawingAnchorMeta(frags[0]!).anchored && textOf(xml) !== ''
}

/** text ahead of an inline chart shares its line */
export function textBeforeDrawing(xml: string): boolean {
  const text = xml.search(/<w:t(?:\s[^>]*)?>[^<]*\S/)
  return text >= 0 && text < xml.indexOf('<w:drawing')
}

/** the text beside `drawing`, for display only, with the drawing put at its anchor */
export function textBeside(
  xml: string,
  detect: string,
  drawing: AnchorPlacement | null,
  shapeText: string | null | undefined,
  ctx: Reader,
  sect: SectionSettings | undefined,
): Partial<Block> {
  const text = textOf(detect)
  const stray = drawing && text ? strayParaRuns(detect, ctx) : null
  if (!stray?.runs.length) return {}
  const frags = topLevelDrawings(detect)
  if (frags.length === 1) placeAnchoredDrawing(drawing!, drawingAnchorMeta(frags[0]!), sect)
  const anchorLine = strayAnchorLine(xml, ctx)
  return {
    previewText: [text, shapeText].filter(Boolean).join('\n'),
    strayRuns: stray.runs,
    ...(stray.styleId ? { strayStyleId: stray.styleId } : {}),
    ...(stray.indent ? { strayIndent: stray.indent } : {}),
    ...(stray.align ? { strayAlign: stray.align } : {}),
    ...(stray.list ? { strayList: stray.list } : {}),
    ...(anchorLine ? { anchorLine } : {}),
  }
}

/** an inline or wrapped chart follows its paragraph's alignment (left by default) */
export function chartAlign(xml: string, styles: Reader['styles']): Pick<Block, 'imageAlign'> {
  const jc =
    tagAttr(xml, 'w:jc', 'w:val') ??
    styles.get(tagAttr(xml, 'w:pStyle', 'w:val') ?? '')?.display?.align
  if (jc === 'center') return { imageAlign: 'center' }
  return jc === 'right' || jc === 'end' ? { imageAlign: 'right' } : {}
}
