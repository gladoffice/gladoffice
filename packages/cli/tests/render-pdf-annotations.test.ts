// SPDX-License-Identifier: Apache-2.0
// `gladoffice render` of a PDF shows what a reader sees: annotations and filled form fields
// are drawn, as the app's own page render draws them (docs/spec/agent-editors.md, pdf_render).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { run, tempDir } from './helpers'

/** one Letter page: a red square annotation (with its appearance) and a text field whose value has no appearance yet */
function annotatedPdf(path: string): string {
  const square = '1 0 0 rg 0 0 100 100 re f'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] /NeedAppearances true /DA (/Helv 24 Tf 0 g) /DR << /Font << /Helv 7 0 R >> >> >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Annots [4 0 R 6 0 R] >>',
    '<< /Type /Annot /Subtype /Square /Rect [100 600 200 700] /C [1 0 0] /IC [1 0 0] /F 4 /AP << /N 5 0 R >> >>',
    `<< /Type /XObject /Subtype /Form /BBox [0 0 100 100] /Length ${square.length} >>\nstream\n${square}\nendstream`,
    '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (WWWWWWWW) /DA (/Helv 24 Tf 0 g) /Rect [100 300 400 340] /F 4 /P 3 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let body = '%PDF-1.7\n'
  const offsets: number[] = []
  objects.forEach((obj, i) => {
    offsets.push(body.length)
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const o of offsets) body += `${String(o).padStart(10, '0')} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  writeFileSync(path, body, 'latin1')
  return path
}

/** count of pixels in a PDF-point rectangle (1:1 scale, origin bottom-left) that match */
function countPixels(
  png: PNG,
  rect: [number, number, number, number],
  match: (r: number, g: number, b: number) => boolean,
): number {
  const [x0, y0, x1, y1] = rect
  let n = 0
  for (let y = png.height - y1; y < png.height - y0; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * png.width + x) * 4
      if (match(png.data[i]!, png.data[i + 1]!, png.data[i + 2]!)) n++
    }
  return n
}

describe('gladoffice render (PDF annotations and forms)', () => {
  it('render draws a PDF’s annotations and filled form fields as a reader sees them', async () => {
    const dir = tempDir()
    const pdf = annotatedPdf(join(dir, 'annotated.pdf'))
    const r = await run(['render', pdf, '--out', join(dir, 'shots'), '--scale', '1', '--json'])
    expect(r.code).toBe(0)
    const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
    expect(png.width).toBe(612)
    // the square annotation: red over its whole rectangle
    const red = countPixels(png, [110, 610, 190, 690], (r, g, b) => r > 200 && g < 60 && b < 60)
    expect(red).toBeGreaterThan(80 * 80 * 0.9)
    // the text field's value: dark glyph pixels inside the field
    const ink = countPixels(png, [100, 300, 400, 340], (r, g, b) => r + g + b < 200)
    expect(ink).toBeGreaterThan(200)
  })
})
