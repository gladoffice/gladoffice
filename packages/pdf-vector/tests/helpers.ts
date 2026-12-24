// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { configurePdfium, getPdfium } from '@gladoffice/platform/pdfium'
import type { VectorPdfium } from '../src'

export async function loadPdfium(): Promise<VectorPdfium> {
  const require = createRequire(import.meta.url)
  configurePdfium({ wasmBinary: readFileSync(require.resolve('@embedpdf/pdfium/pdfium.wasm')) })
  return (await getPdfium()).pdfium as unknown as VectorPdfium
}

/** A PDF whose pages draw the given raw content-stream operators (fonts F1 = Helvetica). */
export async function pdfWith(
  pages: { size?: [number, number]; ops: string; image?: boolean; form?: string }[],
): Promise<Uint8Array> {
  const lib = await import('pdf-lib')
  const doc = await lib.PDFDocument.create()
  const font = await doc.embedFont(lib.StandardFonts.Helvetica)
  // a 2 × 1 picture: red, then half-transparent blue
  const png = await doc.embedPng(PNG_2X1)
  for (const spec of pages) {
    const page = doc.addPage(spec.size ?? [200, 100])
    page.node.setFontDictionary(lib.PDFName.of('F1'), font.ref)
    if (spec.image) page.node.setXObject(lib.PDFName.of('Im1'), png.ref)
    // GS1: fill opacity 0.5, stroke opacity 0.25
    page.node.setExtGState(
      lib.PDFName.of('GS1'),
      doc.context.obj({ Type: 'ExtGState', ca: 0.5, CA: 0.25 }),
    )
    // GS3: a luminosity soft mask; GS4 turns it off
    const maskGroup = doc.context.register(
      doc.context.stream('1 g 0 0 50 50 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 200, 100],
        Group: { S: 'Transparency', CS: 'DeviceGray' },
      }),
    )
    page.node.setExtGState(
      lib.PDFName.of('GS3'),
      doc.context.obj({ Type: 'ExtGState', SMask: { S: 'Luminosity', G: maskGroup } }),
    )
    page.node.setExtGState(
      lib.PDFName.of('GS4'),
      doc.context.obj({ Type: 'ExtGState', SMask: 'None' }),
    )
    // GS2: multiply
    page.node.setExtGState(
      lib.PDFName.of('GS2'),
      doc.context.obj({ Type: 'ExtGState', BM: 'Multiply' }),
    )
    const red2blue = doc.context.obj({
      FunctionType: 2,
      Domain: [0, 1],
      C0: [1, 0, 0],
      C1: [0, 0, 1],
      N: 1,
    })
    // Sh1: axial red → blue from x 0 to 100; Sh2: radial, centre 50 50, radius 40
    const axial = doc.context.obj({
      ShadingType: 2,
      ColorSpace: 'DeviceRGB',
      Coords: [0, 0, 100, 0],
      Function: red2blue,
    })
    const radial = doc.context.obj({
      ShadingType: 3,
      ColorSpace: 'DeviceRGB',
      Coords: [50, 50, 0, 50, 50, 40],
      Function: red2blue,
    })
    const mesh = doc.context.obj({ ShadingType: 4, ColorSpace: 'DeviceRGB' })
    const resources = page.node.Resources()!
    resources.set(lib.PDFName.of('Shading'), doc.context.obj({ Sh1: axial, Sh2: radial }))
    // P1: the axial shading moved 10 right; P2: a tiling pattern; P3: a mesh
    resources.set(
      lib.PDFName.of('Pattern'),
      doc.context.obj({
        P1: doc.context.obj({ PatternType: 2, Shading: axial, Matrix: [1, 0, 0, 1, 10, 0] }),
        P2: doc.context.register(
          doc.context.stream('0 0 5 5 re f', {
            PatternType: 1,
            PaintType: 1,
            TilingType: 1,
            BBox: [0, 0, 10, 10],
            XStep: 10,
            YStep: 10,
            Resources: {},
          }),
        ),
        P3: doc.context.obj({ PatternType: 2, Shading: mesh }),
      }),
    )
    // Fm1: a form with no Resources of its own, so it draws with the page's
    if (spec.form !== undefined)
      page.node.setXObject(
        lib.PDFName.of('Fm1'),
        doc.context.register(
          doc.context.stream(spec.form, {
            Type: 'XObject',
            Subtype: 'Form',
            BBox: [0, 0, 200, 100],
          }),
        ),
      )
    const stream = doc.context.flateStream(spec.ops)
    page.node.addContentStream(doc.context.register(stream))
  }
  return doc.save()
}

const PNG_2X1 = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGP4z8AAQg0AD3oDfnfpf5cAAAAASUVORK5CYII=',
  ),
  (c) => c.charCodeAt(0),
)
