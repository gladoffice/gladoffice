// SPDX-License-Identifier: Apache-2.0
// A minimal Visio drawing (.vsdx), authored here so the converter tests need no downloaded
// file: one 8.5 × 11 inch page with a rectangle and an ellipse, each holding a line of text.
// A .vsdx is an OPC zip of XML parts (document, pages, page). With `caught`, each shape's line
// colour is a colour-table index ("4") instead of "#rrggbb": libvisio first tries it as a colour,
// throws, catches its own exception and reads an index, so the drawing converts only when the
// import library was built with exception handling (tools/lo-wasm/README.md, 2026-11-13).
import { strToU8, zipSync } from 'fflate'

const MAIN = 'http://schemas.microsoft.com/office/visio/2012/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const REL = 'http://schemas.microsoft.com/visio/2010/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships'

export const VISIO_TEXTS = ['GladOffice rectangle', 'GladOffice ellipse'] as const

const rels = (type: string, target: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${type}" Target="${target}"/></Relationships>`

const cells = (values: Record<string, number>) =>
  Object.entries(values)
    .map(([name, value]) => `<Cell N="${name}" V="${value}"/>`)
    .join('')

/** One shape at (x, y) inches, `w` × `h`, drawn by `geometry`, with `text`. */
const shape = (
  id: number,
  x: number,
  y: number,
  w: number,
  h: number,
  geometry: string,
  text: string,
  caught: boolean,
) =>
  `<Shape ID="${id}" Type="Shape">${caught ? '<Cell N="LineColor" V="4"/>' : ''}${cells({
    PinX: x,
    PinY: y,
    Width: w,
    Height: h,
    LocPinX: w / 2,
    LocPinY: h / 2,
    LineWeight: 0.01,
  })}<Section N="Geometry" IX="0">${geometry}</Section><Text>${text}</Text></Shape>`

const rectangle = (w: number, h: number) =>
  [
    ['MoveTo', 0, 0],
    ['LineTo', w, 0],
    ['LineTo', w, h],
    ['LineTo', 0, h],
    ['LineTo', 0, 0],
  ]
    .map(([type, x, y], i) => `<Row T="${type}" IX="${i + 1}">${cells({ X: +x!, Y: +y! })}</Row>`)
    .join('')

const ellipse = (w: number, h: number) =>
  `<Row T="Ellipse" IX="1">${cells({ X: w / 2, Y: h / 2, A: w, B: h / 2, C: w / 2, D: h })}</Row>`

/** The bytes of the drawing; `caught` makes libvisio throw and catch while reading it. */
export function visioSample({ caught = false } = {}): Uint8Array {
  const page = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<PageContents xmlns="${MAIN}" xmlns:r="${R}"><Shapes>${shape(
    1,
    3,
    8,
    4,
    1.5,
    rectangle(4, 1.5),
    VISIO_TEXTS[0],
    caught,
  )}${shape(2, 4.25, 4, 3, 2, ellipse(3, 2), VISIO_TEXTS[1], caught)}</Shapes></PageContents>`
  const files: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/visio/document.xml" ContentType="application/vnd.ms-visio.drawing.main+xml"/>
<Override PartName="/visio/pages/pages.xml" ContentType="application/vnd.ms-visio.pages+xml"/>
<Override PartName="/visio/pages/page1.xml" ContentType="application/vnd.ms-visio.page+xml"/>
</Types>`,
    '_rels/.rels': rels(`${REL}/document`, 'visio/document.xml'),
    'visio/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<VisioDocument xmlns="${MAIN}" xmlns:r="${R}"/>`,
    'visio/_rels/document.xml.rels': rels(`${REL}/pages`, 'pages/pages.xml'),
    'visio/pages/pages.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Pages xmlns="${MAIN}" xmlns:r="${R}"><Page ID="0" NameU="Page-1" Name="Page-1"><PageSheet>${cells({
      PageWidth: 8.5,
      PageHeight: 11,
    })}</PageSheet><Rel r:id="rId1"/></Page></Pages>`,
    'visio/pages/_rels/pages.xml.rels': rels(`${REL}/page`, 'page1.xml'),
    'visio/pages/page1.xml': page,
  }
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))
}
