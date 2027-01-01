// SPDX-License-Identifier: Apache-2.0
// A paragraph with one anchored text box and words of its own is read as an ordinary paragraph,
// the box drawn from the run that holds it (docs/spec/docs-page-pieces.md, Words beside a box).
import { boxesOf } from '../parse-block-passes'
import type { Block, TextboxDisplay } from '../types'

/** a box placed from its paragraph alone; the page's and a group's boxes stay locked blocks */
const fromParagraph = (box: TextboxDisplay) =>
  (box.floating || box.wrapSide || box.bandBottomPx !== undefined) &&
  !(box.pageRelV || box.pageRelX || box.pagePinned || box.pageBand || box.pageBandYPx) &&
  !(box.grouped || box.picture || box.wordArt || box.bandOverflow || box.bandBeside)

/** tracked changes and comments in a box are listed from its locked block */
const MARKED = /<w:(?:ins|del|moveFrom|moveTo|comment\w+|[rp]PrChange)\b/

/** the paragraph `words` reads, its one box in its run; null when it has to stay locked */
export function wordsBesideBox(boxes: TextboxDisplay[], words: () => Block): Block | null {
  const [box] = boxes
  if (boxes.length !== 1 || !box || !fromParagraph(box)) return null
  const block = words()
  // on a line grid the box would lose the grid with its paragraph
  if (block.format?.snapToGrid === false) return null
  const drawings = (block.runs ?? []).filter(({ image }) => image && !image.rule)
  const [held] = drawings
  if (drawings.length !== 1 || held!.image!.dataUrl || MARKED.test(held!.image!.xml)) return null
  if (held!.ins || held!.del) return null
  // a float in the middle of the words would begin at its line, in Word it counts from the first
  const floats = box.wrapSide || box.bandBottomPx !== undefined
  if (floats && block.runs!.find((run) => run.text || run.image) !== held) return null
  // the corners of a turned one reach into the lines above and below its frame
  if (floats && box.rotDeg) return null
  if (box.bandBottomPx !== undefined) delete box.floating
  held!.image!.box = box
  return block
}

/** the block as a locked one with its box, for a comparison, which tells changes in the box too */
export function asLockedBox(block: Block): Block {
  const boxes = block.runs ? boxesOf(block) : []
  if (!boxes.length) return block
  const { runs, ...rest } = block
  const lines = [runs!, ...boxes.flatMap((box) => box.paras.map((para) => para.runs))]
  const previewText = lines.map((line) => line.map((run) => run.text).join('')).join('\n')
  return { ...rest, type: 'passthrough', textboxes: boxes, previewText }
}
