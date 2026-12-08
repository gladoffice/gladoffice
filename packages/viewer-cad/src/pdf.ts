// SPDX-License-Identifier: Apache-2.0
/**
 * Save As PDF (docs/spec/viewers.md, CAD drawing › Save As): one vector page with the
 * pdf-lib already in the repository, loaded on its Save As. Lines and curves as PDF paths
 * (hairlines), fills, text in Helvetica; text Helvetica cannot write (outside WinAnsi) is
 * left out and said so.
 */
import {
  PDFDocument,
  PDFOperator,
  PDFOperatorNames,
  StandardFonts,
  appendBezierCurve,
  closePath,
  degrees,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setCharacterSqueeze,
  setFillingRgbColor,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  LineCapStyle,
  LineJoinStyle,
} from 'pdf-lib'
import { GROUNDS, inkOn } from './colors'
import { CLOSE, CURVE, LINE, MOVE } from './geometry'
import type { Drawing } from './parse'
import { CAP_HEIGHT, paddedExtent, type SvgOptions } from './svg'

/** the longer side of the page, in points (A3's) */
const PAGE_SIDE = 1190.55

const channels = (color: number): [number, number, number] => [
  ((color >> 16) & 255) / 255,
  ((color >> 8) & 255) / 255,
  (color & 255) / 255,
]

export async function drawingToPdf(
  drawing: Drawing,
  options: SvgOptions,
): Promise<{ bytes: Uint8Array; textLeftOut: boolean }> {
  const visible = options.visible ?? drawing.layers.map((layer) => layer.visible)
  const [x0, y0, w, h] = paddedExtent(drawing)
  const k = PAGE_SIDE / Math.max(w, h)
  const pdf = await PDFDocument.create({ updateMetadata: false })
  const page = pdf.addPage([Math.max(1, w * k), Math.max(1, h * k)])
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const px = (x: number) => (x - x0) * k
  const py = (y: number) => (y - y0) * k

  page.drawRectangle({
    x: 0,
    y: 0,
    width: page.getWidth(),
    height: page.getHeight(),
    color: rgb(...channels(GROUNDS[options.ground])),
  })
  const ops: PDFOperator[] = [
    pushGraphicsState(),
    // 0 is the thinnest line the device draws: a hairline at any zoom
    setLineWidth(0),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
  ]
  for (const shape of drawing.shapes) {
    if (!visible[shape.layer]) continue
    const color = channels(inkOn(shape.color, options.ground))
    ops.push(setStrokingRgbColor(...color))
    if (shape.fill) ops.push(setFillingRgbColor(...color))
    const p = shape.path
    for (let i = 0; i < p.length;) {
      const op = p[i++]
      if (op === MOVE) ops.push(moveTo(px(p[i]!), py(p[i + 1]!)))
      else if (op === LINE) ops.push(lineTo(px(p[i]!), py(p[i + 1]!)))
      else if (op === CURVE) {
        ops.push(
          appendBezierCurve(
            px(p[i]!),
            py(p[i + 1]!),
            px(p[i + 2]!),
            py(p[i + 3]!),
            px(p[i + 4]!),
            py(p[i + 5]!),
          ),
        )
        i += 4
      } else if (op === CLOSE) {
        ops.push(closePath())
        continue
      }
      i += 2
    }
    ops.push(shape.fill ? PDFOperator.of(PDFOperatorNames.FillEvenOddAndStroke) : stroke())
  }
  ops.push(popGraphicsState())
  page.pushOperators(...ops)

  let textLeftOut = false
  for (const label of drawing.labels) {
    if (!visible[label.layer]) continue
    const size = (label.height / CAP_HEIGHT) * k
    const cos = Math.cos(label.rotation)
    const sin = Math.sin(label.rotation)
    const color = rgb(...channels(inkOn(label.color, options.ground)))
    label.lines.forEach((text, index) => {
      // a tab (^I) as a space: the PDF font has no tab
      const line = text.replace(/\t/g, ' ')
      if (!line) return
      try {
        font.encodeText(line)
      } catch {
        textLeftOut = true
        return
      }
      const width = font.widthOfTextAtSize(line, size)
      const shift = -width * (label.align / 2)
      const down = index * label.spacing * k
      const x = px(label.x) + shift * cos + down * sin
      const y = py(label.y) + shift * sin - down * cos
      // a fitted line (Aligned, Fit): horizontal scaling to its length
      const squeeze = label.length === undefined || !width ? 0 : (label.length * k * 100) / width
      if (squeeze) page.pushOperators(pushGraphicsState(), setCharacterSqueeze(squeeze))
      page.drawText(line, {
        x,
        y,
        size,
        font,
        color,
        rotate: degrees((label.rotation * 180) / Math.PI),
      })
      if (squeeze) page.pushOperators(popGraphicsState())
    })
  }
  return { bytes: await pdf.save(), textLeftOut }
}
