// SPDX-License-Identifier: Apache-2.0
// A design's print PDF (docs/spec/leaflets.md, Print PDF): bleed, crop marks and fold marks
// around a page already drawn at its trim size.
import type { PDFImage, PDFOperator, PDFPage } from 'pdf-lib'
import type { Guide } from '../types'

const MM = 72 / 25.4
export const BLEED_PT = 3 * MM
/** the marks stand clear of the bleed, so a cut a little off never shows one */
const GAP_PT = 1 * MM
const MARK_PT = 5 * MM
/** the paper around the page on each side */
export const MARGIN_PT = BLEED_PT + GAP_PT + MARK_PT + 1 * MM

/** a mark's two ends, in points from the page's bottom left corner */
export type Mark = { from: [number, number]; to: [number, number]; fold?: true }

/** the crop marks of a page `w` × `h` pt, and a dashed mark at both ends of each fold line */
export function printMarks(w: number, h: number, lines: readonly Guide[], ptPerPx: number): Mark[] {
  const near = BLEED_PT + GAP_PT
  const far = near + MARK_PT
  const across = (x: number, fold?: true): Mark[] => [
    { from: [x, -near], to: [x, -far], ...(fold && { fold }) },
    { from: [x, h + near], to: [x, h + far], ...(fold && { fold }) },
  ]
  const along = (y: number, fold?: true): Mark[] => [
    { from: [-near, y], to: [-far, y], ...(fold && { fold }) },
    { from: [w + near, y], to: [w + far, y], ...(fold && { fold }) },
  ]
  return [
    ...[0, w].flatMap((x) => across(x)),
    ...[0, h].flatMap((y) => along(y)),
    ...lines.flatMap(({ orient, pos }) =>
      orient === 'v' ? across(pos * ptPerPx, true) : along(h - pos * ptPerPx, true),
    ),
  ]
}

/**
 * Widens `page`, whose picture and text are drawn, by the bleed and the marks. The page keeps
 * its corner at 0,0, so its text and links stay where they are: the paper starts below it.
 */
export async function addPrintMarks(
  page: PDFPage,
  picture: PDFImage,
  lines: readonly Guide[],
  ptPerPx: number,
): Promise<void> {
  const [ops, { asArtifact }] = await Promise.all([
    import('pdf-lib'),
    import('@gladoffice/pdf-text'),
  ])
  const { width: w, height: h } = page.getSize()
  const name = page.node.newXObject('Image', picture.ref)
  const [b, m] = [BLEED_PT, MARGIN_PT]
  const out: PDFOperator[] = []

  // text past the page's edge is cut there, as without the marks
  const frame = (x: number, y: number, width: number, height: number) =>
    out.push(ops.rectangle(x, y, width, height), ops.fill())
  out.push(ops.pushGraphicsState(), ops.setFillingRgbColor(1, 1, 1))
  frame(-m, -m, w + 2 * m, m)
  frame(-m, h, w + 2 * m, m)
  frame(-m, 0, m, h)
  frame(w, 0, m, h)
  out.push(ops.popGraphicsState())

  // the page picture mirrored over each edge and corner, cut to the bleed
  for (const i of [-1, 0, 1])
    for (const j of [-1, 0, 1]) {
      if (!i && !j) continue
      const [x, width] = i < 0 ? [-b, b] : i > 0 ? [w, b] : [0, w]
      const [y, height] = j < 0 ? [-b, b] : j > 0 ? [h, b] : [0, h]
      out.push(
        ops.pushGraphicsState(),
        ops.rectangle(x, y, width, height),
        ops.clip(),
        ops.endPath(),
        ops.concatTransformationMatrix(
          i ? -w : w,
          0,
          0,
          j ? -h : h,
          i > 0 ? 2 * w : 0,
          j > 0 ? 2 * h : 0,
        ),
        ops.drawObject(name),
        ops.popGraphicsState(),
      )
    }

  out.push(ops.pushGraphicsState(), ops.setLineWidth(0.25), ops.setStrokingRgbColor(0, 0, 0))
  for (const { from, to, fold } of printMarks(w, h, lines, ptPerPx))
    out.push(
      ops.setDashPattern(fold ? [2, 1.5] : [], 0),
      ops.moveTo(...from),
      ops.lineTo(...to),
      ops.stroke(),
    )
  out.push(ops.popGraphicsState())
  asArtifact(page, () => page.pushOperators(...out))

  page.setMediaBox(-m, -m, w + 2 * m, h + 2 * m)
  page.setCropBox(-m, -m, w + 2 * m, h + 2 * m)
  page.setBleedBox(-b, -b, w + 2 * b, h + 2 * b)
  page.setTrimBox(0, 0, w, h)
}
