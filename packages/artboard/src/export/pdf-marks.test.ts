// SPDX-License-Identifier: Apache-2.0
import { PDFDocument } from 'pdf-lib'
import { expect, describe, it } from 'vitest'
import { addPrintMarks, printMarks } from './pdf-marks'

const MM = 72 / 25.4
// a 1 × 1 JPEG: the page picture
const JPEG =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='

describe('print marks (docs/spec/leaflets.md, Print PDF)', () => {
  it('the trim box is the page and the bleed is 3 mm around it', async () => {
    const pdf = await PDFDocument.create()
    const page = pdf.addPage([600, 400])
    await addPrintMarks(page, await pdf.embedJpg(JPEG), [], 0.75)
    const back = (await PDFDocument.load(await pdf.save())).getPage(0)
    expect(back.getTrimBox()).toEqual({ x: 0, y: 0, width: 600, height: 400 })
    const bleed = back.getBleedBox()
    expect(-bleed.x / MM).toBeCloseTo(3)
    expect((bleed.width - 600) / MM).toBeCloseTo(6)
    const media = back.getMediaBox()
    expect(media.x).toBeLessThan(bleed.x)
    expect(media.x * 2 + media.width).toBeCloseTo(600)
  })

  it('a fold line has a mark at both ends', () => {
    const marks = printMarks(
      600,
      400,
      [
        { orient: 'v', pos: 400 },
        { orient: 'h', pos: 100 },
      ],
      0.75,
    )
    expect(marks.filter((m) => !m.fold)).toHaveLength(8)
    const folds = marks.filter((m) => m.fold)
    expect(folds.map((m) => m.from[0]).slice(0, 2)).toEqual([300, 300])
    expect(folds[0]!.from[1]).toBeLessThan(-3 * MM)
    expect(folds[1]!.from[1]).toBeGreaterThan(400 + 3 * MM)
    // page px run down, PDF points up
    expect(folds.slice(2).map((m) => m.from[1])).toEqual([325, 325])
  })
})
