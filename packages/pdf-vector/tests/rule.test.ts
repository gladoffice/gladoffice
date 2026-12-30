// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-editor.md, Import of .ai and PDF: every painting operator is drawn right or
// leaves a note.
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { PDFDocument, PDFPage } from 'pdf-lib'
import { pdfToSvg, type PdfToSvgOptions, type SvgPage } from '../src'
import { loadPdfium, pdfWith } from './helpers'

/** what `context.obj` takes; its own type leaves out references inside literals */
type Dict = unknown
interface Kit {
  doc: PDFDocument
  page: PDFPage
  /** puts an object in the page's resources */
  put(kind: string, name: string, value: Dict): void
  form(name: string, ops: string, dict?: Record<string, Dict>): void
}

async function file(ops: string, setup?: (kit: Kit) => void): Promise<Uint8Array> {
  const { PDFDict, PDFDocument, PDFName } = await import('pdf-lib')
  const doc = await PDFDocument.load(await pdfWith([{ ops }]))
  const page = doc.getPages()[0]!
  const put: Kit['put'] = (kind, name, value) => {
    const resources = page.node.Resources()!
    const key = PDFName.of(kind)
    if (!resources.lookupMaybe(key, PDFDict)) resources.set(key, doc.context.obj({}))
    resources.lookup(key, PDFDict).set(PDFName.of(name), doc.context.obj(value as never))
  }
  const form: Kit['form'] = (name, content, dict = {}) =>
    put(
      'XObject',
      name,
      doc.context.register(
        doc.context.stream(content, {
          Type: 'XObject',
          Subtype: 'Form',
          BBox: [0, 0, 200, 100],
          ...dict,
        } as never),
      ),
    )
  setup?.({ doc, page, put, form })
  return doc.save()
}

async function draw(
  ops: string,
  setup?: (kit: Kit) => void,
  options?: PdfToSvgOptions,
): Promise<SvgPage> {
  return (await pdfToSvg(await loadPdfium(), await file(ops, setup), options)).pages[0]!
}

const keepsFont = () => true
const RED_BLUE = { FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 0, 1], N: 1 }
const shadingPattern = (shading: Record<string, Dict>, matrix = [1, 0, 0, 1, 0, 0]) =>
  ({
    PatternType: 2,
    Matrix: matrix,
    Shading: { ColorSpace: 'DeviceRGB', Function: RED_BLUE, Extend: [true, true], ...shading },
  }) satisfies Dict
const GROUP = { S: 'Transparency' }

describe('clips, blend modes, opacity and visibility', () => {
  it('a blend mode inside a clip is on the clipped group, which is isolated', async () => {
    const page = await draw('q 10 10 50 50 re W n /GS2 gs 1 0 0 rg 0 0 100 80 re f Q')
    expect(page.svg).toContain('<g mix-blend-mode="multiply" clip-path="url(#clip1)"><path d=')
    expect(page.warnings).toEqual([])
  })

  it('an even-odd clip keeps its rule, a plain one beside it has none', async () => {
    const page = await draw(
      'q 2 0 0 2 0 0 cm 5 5 40 40 re W n 6 6 30 30 re 9 9 9 9 re W* n 0 0 90 90 re f Q ' +
        'q 1 1 30 30 re W n 0 0 90 90 re f Q',
    )
    const rules = [...page.svg.matchAll(/<clipPath id="\w+"><path d="M([^L]+)[^>]*>/g)]
    expect(rules.map((r) => [r[1], r[0].includes('clip-rule="evenodd"')])).toContainEqual([
      '12 88',
      true,
    ])
    expect(rules.filter((r) => r[0].includes('evenodd'))).toHaveLength(1)
    expect(page.warnings).toEqual([])
  })

  it('what a hidden layer holds comes in hidden, by marked content or on a form', async () => {
    const layers = ({ doc, put, form }: Kit) => {
      const off = doc.context.register(doc.context.obj({ Type: 'OCG' }))
      const on = doc.context.register(doc.context.obj({ Type: 'OCG' }))
      put('Properties', 'Off', off)
      put('Properties', 'On', on)
      put('Properties', 'Either', { Type: 'OCMD', OCGs: [off, on] } as never)
      form('F', '0 0 7 7 re f', { OC: off })
      doc.catalog.set(
        doc.context.obj('OCProperties' as never) as never,
        doc.context.obj({ OCGs: [off, on], D: { OFF: [off] } }),
      )
    }
    const page = await draw(
      '/OC /Off BDC 1 0 0 rg 0 0 5 5 re f /OC /On BDC 0 1 0 rg 0 0 5 5 re f EMC EMC ' +
        '/OC /On BDC 0 0 1 rg 0 0 5 5 re f EMC /OC /Either BDC 1 1 0 rg 0 0 5 5 re f EMC /F Do',
      layers,
    )
    const hidden = [...page.svg.matchAll(/<path( display="none")?[^>]*fill="(#\w+)"/g)]
    expect(hidden.map((h) => [h[2], !!h[1]])).toEqual([
      ['#ff0000', true],
      ['#00ff00', true],
      ['#0000ff', false],
      ['#ffff00', false],
      ['#ffff00', false],
    ])
    expect(page.svg).toContain('<g display="none"><path')
  })

  it('a transparency group fades and blends as one, any other form object by object', async () => {
    const ops = '/GS1 gs /GS2 gs 1 0 0 rg /F Do'
    const inside = '0 0 9 9 re f'
    const group = await draw(ops, ({ form }) => form('F', inside, { Group: GROUP }))
    expect(group.svg).toMatch(
      /<g mix-blend-mode="multiply" opacity="0.5"><path d="[^"]+" fill="#ff0000"\/>/,
    )
    const plain = await draw(ops, ({ form }) => form('F', inside))
    expect(plain.svg).toMatch(/<g><path mix-blend-mode="multiply" [^>]*fill-opacity="0.502"/)
  })

  it('what blends inside a clipped form reaches the page; an isolated group keeps it in', async () => {
    const ops = 'q 5 5 50 50 re W n /F Do Q'
    const inside = '/GS2 gs 0 0 9 9 re f'
    const open = await draw(ops, ({ form }) => form('F', inside, { Group: GROUP }))
    expect(open.svg).toContain('</defs><g><g mix-blend-mode="multiply" clip-path=')
    expect(open.warnings).toEqual([])
    const isolated = await draw('/F Do', ({ form }) =>
      form('F', inside, { Group: { ...GROUP, I: true } }),
    )
    expect(isolated.svg).toContain('<g style="isolation:isolate"><path mix-blend-mode="multiply"')
    // SVG isolates a group with an opacity
    const faded = await draw('/GS1 gs /F Do', ({ form }) => form('F', inside, { Group: GROUP }))
    expect(faded.warnings).toEqual(['simplified'])
    const knockout = await draw('/F Do', ({ form }) =>
      form('F', '0 0 9 9 re f 1 1 9 9 re f', { Group: { ...GROUP, K: true } }),
    )
    expect(knockout.warnings).toEqual(['simplified'])
  })
})

describe('strokes', () => {
  it('a miter join keeps the limit of the PDF, 10 when it sets none', async () => {
    expect((await draw('6 w 10 35 m 100 50 l 10 65 l S')).svg).toContain('stroke-miterlimit="10"')
    expect((await draw('3 M 10 35 m 100 50 l 10 65 l S')).svg).toContain('stroke-miterlimit="3"')
  })

  it('stroked text keeps its width, opacity and pattern, as text and as outlines', async () => {
    const ops = 'q 2 0 0 2 0 0 cm /GS1 gs BT /F1 20 Tf 2 Tr 0.3 w 0 0 1 RG 10 10 Td (I) Tj ET Q'
    for (const options of [{ keepsFont }, {}])
      expect((await draw(ops, undefined, options)).svg).toMatch(
        /fill="#000000" fill-opacity="0.502" stroke="#0000ff" stroke-opacity="0.251" stroke-width="0.6"/,
      )
    // the text matrix scales the glyphs, not the pen; the element's transform is taken back
    const turned = 'BT /F1 1 Tf 2 Tr 3 w /Pattern CS /P1 SCN 0 20 -20 0 50 10 Tm (I) Tj ET'
    const text = await draw(turned, undefined, { keepsFont })
    expect(text.svg).toContain('stroke="url(#gradient1)" stroke-width="0.15"')
    // the axis from x 10 to 110 on the page, seen from inside the turned text
    expect(text.svg).toContain('x1="-0.5" y1="-2" x2="-0.5" y2="3"')
    expect((await draw(turned)).svg).toContain('stroke="url(#gradient1)" stroke-width="3"')
  })

  it('a stroke stretched one way is noted', async () => {
    const page = await draw('5 0 0 1 0 0 cm 2 w 1 1 m 9 9 l S')
    expect(page.warnings).toEqual(['simplified'])
  })
})

describe('text', () => {
  const words = (ops: string, setup?: (kit: Kit) => void) => draw(ops, setup, { keepsFont })
  /** F2: Helvetica with a ligature at 1 and a small capital at 2, each said to be letters */
  const special = ({ doc, page }: Kit) => {
    const map =
      'begincmap 1 begincodespacerange <00> <ff> endcodespacerange 2 beginbfchar ' +
      '<01> <00660069> <02> <0061> endbfchar 1 beginbfrange <41> <7a> <0041> endbfrange endcmap'
    page.node.setFontDictionary(
      doc.context.obj('F2' as never) as never,
      doc.context.register(
        doc.context.obj({
          Type: 'Font',
          Subtype: 'Type1',
          BaseFont: 'Helvetica',
          Encoding: { Type: 'Encoding', Differences: [1, 'fi', 'A', 65, 'A', 97, 'a', 'b'] },
          FirstChar: 1,
          LastChar: 2,
          Widths: [500, 667],
          ToUnicode: doc.context.register(doc.context.stream(map)),
        } as never),
      ) as never,
    )
  }
  const outline = (page: SvgPage) => /<path d="([^"]+)"/.exec(page.svg)?.[1]

  it('a plain line stays editable, laid out without kerning or ligatures', async () => {
    const page = await words('BT /F1 20 Tf 10 40 Td (AV office) Tj ET')
    expect(page.svg).toContain('>AV office</text>')
    expect(page.svg).toContain('style="font-kerning:none;font-variant-ligatures:none"')
    // a rounding of the generator's is within the tolerance, 2 % of the font size
    expect((await words('BT /F1 20 Tf [(A) 15 (V)] TJ ET')).svg).toContain('>AV</text>')
    const scaled = '0.0001 0 0 0.0001 0 0 cm BT /F1 200000 Tf 1000000 400000 Td (AV) Tj ET'
    expect((await words(scaled)).svg).toContain('>AV</text>')
  })

  it('letter spacing and kerning gaps become outlines, each glyph where the PDF has it', async () => {
    const left = (page: SvgPage) =>
      outline(page)!
        .split('M')
        .slice(1)
        .map((part) => Math.min(...[...part.matchAll(/(-?[\d.]+) -?[\d.]+/g)].map((p) => +p[1]!)))
    const [i1, i2] = left(await words('BT /F1 20 Tf 10 Tc 10 40 Td (II) Tj ET'))
    expect(i2! - i1!).toBeCloseTo(0.278 * 20 + 10, 1)
    const [k1, k2] = left(await words('BT /F1 20 Tf 10 40 Td [(I) -4000 (I)] TJ ET'))
    expect(k2! - k1!).toBeCloseTo(0.278 * 20 + 80, 1)
  })

  it('a ligature and a small capital are outlined by their codes, not their letters', async () => {
    const capital = outline(await draw('BT /F1 20 Tf 10 40 Td (A) Tj ET'))
    // the code 2 draws an A and says it is an a
    const small = await words('BT /F2 20 Tf 10 40 Td <02> Tj 60 0 Td (a) Tj ET', special)
    expect(outline(small)).toBe(capital)
    expect(small.svg).not.toContain('<text')
    const ligature = await words('BT /F2 20 Tf 10 40 Td <01> Tj ET', special)
    expect(ligature.warnings).toEqual([])
    const f = await draw('BT /F1 20 Tf 10 40 Td (f) Tj ET')
    expect(outline(ligature)!.length).toBeGreaterThan(outline(f)!.length)
    expect(ligature.svg).not.toContain('<text')
  })

  it('text that says other text than it shows is outlined as it shows', async () => {
    const page = await words('/Span <</ActualText (x)>> BDC BT /F1 20 Tf 10 40 Td (A) Tj ET EMC')
    expect(outline(page)).toBe(outline(await draw('BT /F1 20 Tf 10 40 Td (A) Tj ET')))
    expect(page.warnings).toEqual([])
  })

  it('text without outlines is noted; spaces are not', async () => {
    const type3 = ({ doc, page }: Kit) => {
      const glyph = doc.context.register(
        doc.context.stream('1000 0 0 0 750 750 d1 0 0 750 750 re f'),
      )
      page.node.setFontDictionary(
        doc.context.obj('T3' as never) as never,
        doc.context.register(
          doc.context.obj({
            Type: 'Font',
            Subtype: 'Type3',
            FontBBox: [0, 0, 750, 750],
            FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
            CharProcs: { a: glyph },
            Encoding: { Type: 'Encoding', Differences: [65, 'a'] },
            FirstChar: 65,
            LastChar: 65,
            Widths: [1000],
            Resources: {},
          }),
        ) as never,
      )
    }
    const drawn = await draw('BT /T3 20 Tf 10 40 Td (AA) Tj ET 0 0 9 9 re f', type3)
    expect(drawn.warnings).toEqual(['text'])
    const spaces = await draw('BT /F1 20 Tf 2 Tr 3 w 10 10 Td ( ) Tj (A) Tj (  ) Tj ET')
    expect(spaces.warnings).toEqual([])
  })

  it('text drawn twice in nearly one place is drawn twice', async () => {
    const ops =
      'BT /F1 40 Tf 1 0 0 rg 20 40 Td (Twice) Tj ET BT /F1 40 Tf 0 0 1 rg 20.5 39.5 Td (Twice) Tj ET'
    const twice = await draw(ops)
    expect(twice.svg.match(/<path [^>]*fill="#\w+"/g)).toHaveLength(2)
    expect(twice.warnings).toEqual([])
    const inForm = await draw('1 0 0 1 9 9 cm /F Do', ({ form, page }) =>
      form('F', ops, { Resources: page.node.Resources() }),
    )
    expect(inForm.svg.match(/<path [^>]*fill="#\w+"/g)).toHaveLength(2)
    const letters = await draw(`BT /F1 12 Tf ${'(t) Tj 11 0 0 11 9 9 Tm ( ) Tj '.repeat(400)} ET`)
    expect(letters.svg.match(/<path /g)).toHaveLength(400)
    expect(letters.warnings).toEqual([])
    const sizes = Array.from({ length: 80 }, (_, i) => `/F1 ${i % 2 ? 12 : 11.04} Tf ( ) Tj `)
    expect((await draw(`BT ${sizes.join('')} ET`)).warnings).toEqual([])
  })

  it('a font written inside the resources is outlined as one with a number of its own', async () => {
    const font = { Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' }
    const page = await draw('BT /F9 20 Tf 10 40 Td (A) Tj ET', ({ put }) => put('Font', 'F9', font))
    expect(outline(page)).toBe(outline(await draw('BT /F1 20 Tf 10 40 Td (A) Tj ET')))
    expect(page.warnings).toEqual([])
  })

  it('every code has a label of its own', async () => {
    const { askedBy, labelOf } = await import('../src/codes')
    const labels = [...Array(0x10000).keys()].map(labelOf)
    // two codes with one label could not be told apart
    expect(new Set(labels).size).toBe(0x10000)
    const asked = new Set(labels.map((label) => JSON.stringify(askedBy(label))))
    expect(asked.size).toBe(0x10000)
    expect(asked).not.toContain('null')
  })

  it('the codes D800 to EAFF of a composite font are outlined', async () => {
    const { readFileSync } = await import('node:fs')
    const { PDFName } = await import('pdf-lib')
    const ttf = readFileSync(
      new URL('../../../apps/pdf/tests/fixtures/fonts/RareHan-Test.ttf', import.meta.url),
    )
    // four glyphs in turn, by code
    const glyphs = Uint8Array.from({ length: 0x20000 }, (_, i) => (i % 2 ? 1 + ((i >> 1) % 4) : 0))
    const composite = (inside: boolean) => (kit: Kit) => {
      const { context } = kit.doc
      const ref = (value: Dict) => context.register(context.obj(value as never))
      const descriptor = ref({
        Type: 'FontDescriptor',
        FontName: 'Rare',
        Flags: 4,
        FontBBox: [0, 0, 1000, 1000],
        FontFile2: context.register(context.flateStream(ttf)),
      })
      const descendant = ref({
        Type: 'Font',
        Subtype: 'CIDFontType2',
        BaseFont: 'Rare',
        CIDSystemInfo: { Registry: 'Adobe', Ordering: 'Identity', Supplement: 0 },
        FontDescriptor: descriptor,
        DW: 1000,
        CIDToGIDMap: context.register(context.flateStream(glyphs)),
      })
      const font = {
        Type: 'Font',
        Subtype: 'Type0',
        BaseFont: 'Rare',
        Encoding: 'Identity-H',
        DescendantFonts: [descendant],
      }
      const node = kit.page.node
      if (inside) kit.put('Font', 'Rare', font)
      else node.setFontDictionary(PDFName.of('Rare'), ref(font))
    }
    const text = (codes: string) => `BT /Rare 20 Tf 10 40 Td <${codes}> Tj ET`
    const plain = await draw(text('0002000300020003'), composite(false))
    expect(outline(plain)!.length).toBeGreaterThan(100)
    for (const inside of [false, true]) {
      const rare = await draw(text('d8020003e002eaff'), composite(inside))
      expect(outline(rare)).toBe(outline(plain))
      expect(rare.warnings).toEqual([])
    }
  })

  it('the copy by code holds no pictures', async () => {
    const { readPaintEvents } = await import('../src/content')
    const picture = ({ doc, put }: Kit) =>
      put(
        'XObject',
        'Im',
        doc.context.register(
          doc.context.stream(new Uint8Array(300_000), {
            Type: 'XObject',
            Subtype: 'Image',
            Width: 1000,
            Height: 100,
            BitsPerComponent: 8,
            ColorSpace: 'DeviceRGB',
          } as never),
        ),
      )
    const bytes = await file('BT /F1 20 Tf (A) Tj ET 9 0 0 9 0 0 cm /Im Do', picture)
    const reading = await readPaintEvents(bytes, undefined, 1e6)
    expect(reading!.byCode!.length).toBeLessThan(50_000)
  })

  it('a page over the object budget keeps the text before the limit, pictures or not', async () => {
    const picture = ({ doc, put }: Kit) => {
      const image = { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, BitsPerComponent: 8 }
      const dict = { ...image, ColorSpace: 'DeviceGray' }
      put('XObject', 'Im', doc.context.register(doc.context.stream('x', dict as never)))
    }
    const text = 'BT /F1 20 Tf 10 40 Td (A) Tj ET '
    const page = await draw(text + '/Im Do '.repeat(3) + text, picture, { budget: { objects: 3 } })
    expect(outline(page)).toBeDefined()
    expect(page.warnings).toEqual(['budget'])
  })

  it('text used as a clip is noted on what it would have cut', async () => {
    const page = await draw('q BT /F1 60 Tf 7 Tr 10 20 Td (HI) Tj ET 1 0 0 rg 0 0 99 90 re f Q')
    expect(page.svg).toContain('fill="#ff0000"')
    expect(page.warnings).toEqual(['simplified'])
    const after = await draw('q BT /F1 60 Tf 7 Tr (HI) Tj ET Q 0 0 9 9 re f')
    expect(after.warnings).toEqual([])
  })
})

it('a soft-masked picture under a slanted clip keeps its pixels', async () => {
  const picture = ({ doc, put }: Kit) => {
    const image = { Type: 'XObject', Subtype: 'Image', Width: 40, Height: 10, BitsPerComponent: 8 }
    const grey = new Uint8Array(400).fill(255)
    const mask = doc.context.register(
      doc.context.stream(grey, { ...image, ColorSpace: 'DeviceGray' } as never),
    )
    const dict = { ...image, ColorSpace: 'DeviceGray', SMask: mask }
    put('XObject', 'Im', doc.context.register(doc.context.stream(grey, dict as never)))
  }
  const alphas = async (clip: string) => {
    const page = await draw(`q ${clip} W n 60 60 -15 15 60 10 cm /Im Do Q`, picture)
    const png = Buffer.from(/base64,([^"]+)/.exec(page.svg)![1]!, 'base64')
    const at = png.indexOf('IDAT')
    const rows = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)))
    // a filter byte, then 40 pixels
    return Array.from({ length: 400 }, (_, i) => rows[Math.floor(i / 40) * 161 + 4 + (i % 40) * 4]!)
  }
  // the picture's own outline, a little wider
  const whole = await alphas('60 8 m 122 70 l 105 87 l 43 25 l h')
  expect(whole.filter((alpha) => alpha < 250)).toHaveLength(0)
  // its lower left half
  const half = await alphas('60 8 m 90 38 l 73 55 l 43 25 l h')
  expect([half[5 * 40 + 5], half[5 * 40 + 35]]).toEqual([255, 0])
})

describe('gradients', () => {
  const fill = '/Pattern cs /G scn 0 0 100 100 re f'
  const radial = (coords: number[], more: Record<string, Dict> = {}, matrix?: number[]) =>
    draw(fill, ({ put }) =>
      put('Pattern', 'G', shadingPattern({ ShadingType: 3, Coords: coords, ...more }, matrix)),
    )
  const stops = (page: SvgPage) =>
    [...page.svg.matchAll(/<stop offset="([^"]+)" stop-color="([^"]+)"/g)].map((s) => [s[1], s[2]])

  it('a radial gradient that ends at a point or starts at a circle keeps its colours', async () => {
    const inward = await radial([50, 50, 40, 50, 50, 0])
    expect(inward.svg).toContain('cx="50" cy="50" r="40" fx="50" fy="50"')
    expect(stops(inward)[0]).toEqual(['0', '#0000ff'])
    expect(stops(inward).at(-1)).toEqual(['1', '#ff0000'])
    // from radius 10 at x 45 to radius 40 at x 60: the circles start from a point at x 40
    const ring = await radial([45, 50, 10, 60, 50, 40])
    expect(ring.svg).toContain('cx="60" cy="50" r="40" fx="40" fy="50"')
    expect(stops(ring)[0]).toEqual(['0.25', '#ff0000'])
    expect(inward.warnings).toEqual([])
  })

  it('circles beside one another are no SVG gradient: left out with the note', async () => {
    const cone = await radial([20, 50, 10, 80, 50, 10])
    expect(cone.svg).not.toContain('<path')
    expect(cone.warnings).toEqual(['shading'])
  })

  it('a gradient that does not go on past its ends is clear there', async () => {
    const page = await radial([50, 50, 0, 50, 50, 40], { Extend: [true, false] })
    expect(page.svg).toContain(
      '<stop offset="1" stop-color="#0000ff"/><stop offset="1" stop-color="#0000ff" stop-opacity="0"/></radial',
    )
  })

  it('a slanted linear gradient keeps its colour lines, a stretched radial one its ellipse', async () => {
    // x' = x + y: the colour lines slant, so the axis turns to stand square on them
    const linear = await draw(fill, ({ put }) =>
      put(
        'Pattern',
        'G',
        shadingPattern({ ShadingType: 2, Coords: [0, 0, 100, 0] }, [1, 0, 1, 1, 0, 0]),
      ),
    )
    expect(linear.svg).toContain('x1="0" y1="100" x2="50" y2="150"')
    const ellipse = await radial([0, 0, 0, 0, 0, 1], {}, [40, 0, 0, 10, 50, 50])
    expect(ellipse.svg).toContain('r="20"')
    expect(ellipse.svg).toContain('gradientTransform="matrix(2 0 0 -0.5 50 50)"')
  })

  it('sh is placed by the matrix in force and takes the opacity', async () => {
    const page = await draw('/GS1 gs 2 0 0 2 5 0 cm /Sh1 sh')
    expect(page.svg).toContain('x1="5" y1="100" x2="205" y2="100"')
    expect(page.svg).toContain('<rect opacity="0.5" ')
  })

  it('a pattern set in or before a form with a Matrix stays where it is', async () => {
    const moved = { Matrix: [1, 0, 0, 1, 30, 0] }
    const before = await draw('/Pattern cs /P1 scn 1 0 0 1 7 0 cm /F Do', ({ form }) =>
      form('F', '0 0 9 9 re f', moved),
    )
    expect(before.svg).toContain('x1="10" y1="100" x2="110" y2="100"')
    const within = await draw('1 0 0 1 7 0 cm /F Do', ({ form }) =>
      form('F', '/Pattern cs /P1 scn 0 0 9 9 re f', moved),
    )
    expect(within.svg).toContain('x1="47" y1="100" x2="147" y2="100"')
  })

  it('an encrypted file keeps its gradients and blend modes', async () => {
    const m = await loadPdfium()
    const raw = m as unknown as {
      _EPDF_SetEncryption(doc: number, user: number, owner: number, rights: number): number
    }
    const bytes = await file('/GS2 gs /Pattern cs /P1 scn 0 0 100 100 re f')
    const at = (data: Uint8Array) => {
      const pointer = m._malloc(data.length)
      m.HEAPU8.set(data, pointer)
      return pointer
    }
    const doc = m._FPDF_LoadMemDocument(at(bytes), bytes.length, 0)
    const text = (s: string) => at(new TextEncoder().encode(`${s}\0`))
    expect(raw._EPDF_SetEncryption(doc, text(''), text('owner'), -1)).toBeTruthy()
    const writer = m._PDFiumExt_OpenFileWriter()
    m._FPDF_SaveAsCopy(doc, writer, 0)
    const size = m._PDFiumExt_GetFileWriterSize(writer)
    const buffer = m._malloc(size)
    m._PDFiumExt_GetFileWriterData(writer, buffer, size)
    const locked = m.HEAPU8.slice(buffer, buffer + size)
    expect(new TextDecoder('latin1').decode(locked)).toContain('/Encrypt')
    const page = (await pdfToSvg(m, locked)).pages[0]!
    expect(page.svg).toContain('mix-blend-mode="multiply"')
    expect(page.svg).toContain('fill="url(#gradient1)"')
    expect(page.warnings).toEqual([])
  })
})

it('content streams that cannot be read are noted, never silently drawn plain', async () => {
  const bytes = await file('/GS2 gs 0 0 9 9 re f', ({ doc, page }) =>
    page.node.addContentStream(
      doc.context.register(
        doc.context.stream('not deflated at all', { Filter: 'FlateDecode' } as never),
      ),
    ),
  )
  const page = (await pdfToSvg(await loadPdfium(), bytes)).pages[0]!
  expect(page.svg).toContain('<path')
  expect(page.warnings).toEqual(['simplified'])
})
