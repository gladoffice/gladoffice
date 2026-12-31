// SPDX-License-Identifier: Apache-2.0
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { concat, pngChunk } from '@gladoffice/platform/png'
import { unzlibSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  createBlankProject,
  createEllipse,
  createForeign,
  createGroup,
  createImage,
  createPath,
  createRect,
  createText,
} from '../model/factories'
import type { Project, SceneNode } from '../model/types'
import { MakeMaskCommand } from '../store/clip-actions'
import { importSvg } from './svg-import'
import { svgToPdf } from './batch-pdf'
import { exportPdf } from './pdf-export'

function projectOf(nodes: SceneNode[], overrides: Partial<Project> = {}): Project {
  return {
    ...createBlankProject(),
    width: 400,
    height: 200,
    background: 'rgba(0,0,0,0)',
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes
      .filter((node) => !nodes.some((n) => n.type === 'group' && n.children.includes(node.id)))
      .map((n) => n.id),
    ...overrides,
  }
}

/** Every stream of the file, inflated when it is compressed. */
function streams(bytes: Uint8Array): string {
  const text = new TextDecoder('latin1').decode(bytes)
  const out: string[] = []
  const pattern = /(?<!end)stream\r?\n/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    const start = match.index + match[0].length
    const end = text.indexOf('endstream', start)
    if (end < 0) break
    const raw = bytes.subarray(start, end)
    try {
      out.push(new TextDecoder('latin1').decode(unzlibSync(raw)))
    } catch {
      out.push(new TextDecoder('latin1').decode(raw))
    }
    pattern.lastIndex = end
  }
  return `${text}\n${out.join('\n')}`
}

const PNG_1X1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

// a real 2 × 1 baseline JPEG
const JPEG_2X1 =
  'data:image/jpeg;base64,' +
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4' +
  'UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2Nj' +
  'Y2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAABAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcI' +
  'CQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRol' +
  'JicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ip' +
  'qrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAA' +
  'AAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLR' +
  'ChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaX' +
  'mJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEA' +
  'PwDHooorhPqD/9k='

describe('exportPdf', () => {
  it('PDF sizes the page from fixed SVG lengths and scales the viewBox', async () => {
    for (const length of ['25.4mm', '2.54cm', '1in', '72pt', '6pc', '96', '96px']) {
      const { project } = importSvg(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${length}" height="2in" viewBox="0 0 24 48"/>`,
      )
      const { bytes } = await exportPdf(project)
      const page = (await PDFDocument.load(bytes)).getPage(0)
      expect(page.getWidth()).toBeCloseTo(72)
      expect(page.getHeight()).toBeCloseTo(144)
      expect(streams(bytes)).toContain('3 0 0 -3 0 144 cm')
    }
  })

  it('Helvetica keeps stroke alone and with fill', async () => {
    for (const [fill, mode] of [
      ['none', 1],
      ['#0000ff', 2],
    ] as const) {
      const { project } = importSvg(
        `<svg xmlns="http://www.w3.org/2000/svg"><text fill="${fill}" stroke="#ff0000" stroke-width="3" stroke-dasharray="4 2" opacity="0.5">HOLLOW</text></svg>`,
      )
      const content = streams((await exportPdf(project)).bytes)
      expect(content).toContain('<484F4C4C4F57> Tj')
      expect(content).toContain(`${mode} Tr`)
      expect(content).toContain('1 0 0 RG')
      expect(content).toContain('3 w')
      expect(content).toMatch(/\[\s*4 2\s*\] 0 d/)
      expect(content).toContain('/CA 0.5')
      if (mode === 2) expect(content).toContain('0 0 1 rg')
    }
  })

  it('the page is the artboard in points', async () => {
    const { bytes } = await exportPdf(projectOf([]))
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount()).toBe(1)
    const { width, height } = pdf.getPage(0).getSize()
    expect(width).toBeCloseTo(300)
    expect(height).toBeCloseTo(150)
  })

  it('shapes are vector paths with their fill and stroke', async () => {
    const rect = createRect({
      id: 'r',
      width: 100,
      height: 50,
      transform: { x: 10, y: 20 },
      fill: { kind: 'solid', color: '#ff0000' },
      stroke: {
        paint: { kind: 'solid', color: '#0000ff' },
        width: 4,
        cap: 'round',
        join: 'bevel',
        dash: [6, 2],
        dashOffset: 1,
      },
    })
    const content = streams((await exportPdf(projectOf([rect]))).bytes)
    // the page's y-down space in points
    expect(content).toMatch(/0\.75 0 0 -0\.75 0 150 cm/)
    expect(content).toMatch(/1 0 0 rg/)
    expect(content).toMatch(/0 0 1 RG/)
    expect(content).toMatch(/4 w/)
    expect(content).toMatch(/1 J/)
    expect(content).toMatch(/2 j/)
    expect(content).toMatch(/\[6 2\] 1 d/)
    expect(content).toMatch(/\bB\b/)
    // a vector path, no picture
    expect(content).toMatch(/ c\b|\bl\b|\bc\n/)
    expect(content).not.toMatch(/\/Subtype\s*\/Image/)
  })

  it('a linear and a radial gradient become shadings', async () => {
    const stops = [
      { offset: 0, color: '#ffffff', opacity: 1 },
      { offset: 0.5, color: '#ff8800', opacity: 1 },
      { offset: 1, color: '#000000', opacity: 1 },
    ]
    const linear = createRect({
      id: 'a',
      fill: { kind: 'linear-gradient', from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, stops },
    })
    const radial = createEllipse({
      id: 'b',
      fill: {
        kind: 'radial-gradient',
        center: { x: 0, y: 0 },
        radius: 60,
        focal: { x: -20, y: -20 },
        stops,
      },
    })
    const content = streams((await exportPdf(projectOf([linear, radial]))).bytes)
    expect(content).toMatch(/\/ShadingType 2/)
    expect(content).toMatch(/\/ShadingType 3/)
    expect(content).toMatch(/\/Coords \[ -20 -20 0 0 0 60 \]/)
    expect(content).toMatch(/\/FunctionType 3/)
    expect(content).toMatch(/\/Pattern cs/)
  })

  it('opacity and colour alpha become graphics states', async () => {
    const inner = createRect({
      id: 'in',
      opacity: 0.5,
      fill: { kind: 'solid', color: 'rgba(0,128,0,0.5)' },
    })
    const group = createGroup({ id: 'g', opacity: 0.5, children: ['in'] })
    const content = streams((await exportPdf(projectOf([group, inner]))).bytes)
    // 0.5 × 0.5 down the tree, then the colour's own 0.5
    expect(content).toMatch(/\/ca 0\.125/)
  })

  it('the drawing is posed at the playhead', async () => {
    const rect = createRect({ id: 'box', width: 10, height: 10 })
    const project = projectOf([rect], {
      duration: 1000,
      tracks: [
        {
          id: 't',
          nodeId: 'box',
          property: 'x',
          keyframes: [
            { id: 'k0', time: 0, value: 0, easing: { kind: 'linear' } },
            { id: 'k1', time: 1000, value: 200, easing: { kind: 'linear' } },
          ],
        },
      ],
    })
    const at = (bytes: Uint8Array) => streams(bytes).match(/1 0 0 1 (\S+) 0 cm/)?.[1]
    expect(at((await exportPdf(project, { timeMs: 0 })).bytes)).toBe('0')
    expect(at((await exportPdf(project, { timeMs: 500 })).bytes)).toBe('100')
  })

  it('text without a carried font is Helvetica with a notice', async () => {
    const text = createText({ id: 't', text: 'Hello', fontFamily: 'Fancy Sans' })
    const result = await exportPdf(projectOf([text]))
    expect(streams(result.bytes)).toMatch(/Helvetica/)
    expect(result.notices).toContainEqual({
      key: 'export.pdf.textFont',
      vars: { fonts: 'Fancy Sans' },
    })
    expect(result.notices).toHaveLength(1)
  })

  it('the characters Helvetica lacks are named, and only when there are some', async () => {
    const names = createText({ id: 't', text: 'Müller &\u200b Söhne 王 王 你', fontFamily: 'X' })
    expect((await exportPdf(projectOf([names]))).notices).toEqual([
      { key: 'export.pdf.textFont', vars: { fonts: 'X' } },
      { key: 'export.pdf.leftOut', vars: { characters: '王 你' } },
    ])
  })

  it('names five characters at most, no invisible one, and no font for text in Helvetica', async () => {
    const own = createText({ id: 't', text: '❤️ 👩‍🚀 一二三四', fontFamily: 'Helvetica, sans-serif' })
    expect((await exportPdf(projectOf([own]))).notices).toEqual([
      { key: 'export.pdf.leftOut', vars: { characters: '❤ 👩 🚀 一 二 …' } },
    ])
  })

  it('text with outlines is a path, with no font', async () => {
    const text = createText({ id: 't', text: 'Hi', fill: { kind: 'solid', color: '#123456' } })
    const result = await exportPdf(projectOf([text]), {
      text: { outlines: new Map([['t', 'M0 0 L10 0 L10 -10 Z']]) },
    })
    const content = streams(result.bytes)
    expect(content).not.toMatch(/Helvetica/)
    expect(result.notices).toEqual([])
    // an empty page would pass the two checks above: the outline is painted in the text's fill
    const paint = /0\.0\d+ 0\.2\d* 0\.3\d+ rg\n([\s\S]*?)\nf\n/.exec(content)
    expect(paint, 'the outline is filled in #123456').not.toBeNull()
    expect(paint![1]).toMatch(/^0 0 m\n/m)
    expect(paint![1]).toMatch(/ 10 0 c\n/)
    expect(paint![1]).toMatch(/ 10 -10 c\n/)
  })

  it('PNG and JPEG pictures are fitted as xMidYMid meet', async () => {
    const png = createImage({ id: 'p', href: PNG_1X1, width: 20, height: 10 })
    const jpeg = createImage({ id: 'j', href: JPEG_2X1, width: 20, height: 20 })
    const stretched = createImage({
      id: 's',
      href: JPEG_2X1,
      width: 30,
      height: 30,
      attrs: { preserveAspectRatio: 'none' },
    })
    const result = await exportPdf(projectOf([png, jpeg, stretched]))
    expect(result.notices).toEqual([])
    const content = streams(result.bytes)
    expect(content).toMatch(/\/Filter\s*\/DCTDecode/)
    // the matrices of the picture space (y-down, rows top-down): 1 × 1 in 20 × 10 is a
    // centred 10 × 10, 2 × 1 in 20 × 20 a centred 20 × 10, and "none" fills the frame
    expect(content).toMatch(/\n10 0 0 -10 5 10 cm\n/)
    expect(content).toMatch(/\n20 0 0 -10 0 15 cm\n/)
    expect(content).toMatch(/\n30 0 0 -30 0 30 cm\n/)
    expect(content.match(/\/GoI-?\d* Do/g)).toHaveLength(3)
  })

  it('a clipping group is cut by its top shape, which is not drawn', async () => {
    const red = { kind: 'solid', color: '#ff0000' } as const
    const picture = createRect({ id: 'in', width: 100, height: 50, fill: red })
    const cut = createRect({
      id: 'cut',
      width: 10,
      height: 20,
      transform: { x: 5, y: 7, scaleX: 2, anchorX: 0, anchorY: 0 },
      fill: { kind: 'solid', color: '#0000ff' },
    })
    const group = createGroup({ id: 'g', children: ['in', 'cut'] })
    group.clip = true
    const after = createRect({ id: 'after', width: 4, height: 4 })
    const result = await exportPdf(projectOf([group, picture, cut, after]))
    const content = streams(result.bytes)
    expect(result.notices).toEqual([])
    expect(content).not.toMatch(/0 0 1 rg/)
    // the shape in the group's space, set as the clip before the layer it cuts is painted
    const clipped = /\n5 7 m\n([\s\S]*?)\nW\nn\n([\s\S]*)/.exec(content)
    expect(clipped, 'the shape is the clip').not.toBeNull()
    expect(clipped![1]).toMatch(/ 25 27 c\n/)
    expect(clipped![2]).toMatch(/1 0 0 rg/)
    // the group's end takes the clip away again: as many saves as restores
    expect(content.match(/^q$/gm)!.length).toBe(content.match(/^Q$/gm)!.length)
    // text that is not outlined cannot cut: the layers are drawn whole, and it is said
    const text = createText({ id: 'cut', text: 'Hi' })
    const whole = await exportPdf(projectOf([group, picture, text]))
    expect(whole.notices).toEqual([{ key: 'export.pdf.keptMarkup' }])
    expect(streams(whole.bytes)).toMatch(/1 0 0 rg/)
  })

  it('a photo is turned by its Exif orientation, and fitted as it is seen', async () => {
    const [start, rest] = [
      atob(JPEG_2X1.split(',')[1]!).slice(0, 2),
      atob(JPEG_2X1.split(',')[1]!).slice(2),
    ]
    const photo = (orientation: number) =>
      createImage({
        id: `o${orientation}`,
        href: `data:image/jpeg;base64,${btoa(`${start}\xff\xe1\0\x22Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0${String.fromCharCode(orientation)}\0\0\0\0\0\0${rest}`)}`,
        width: 20,
        height: 20,
      })
    // 2 × 1 seen as 1 × 2 in 20 × 20: 10 × 20 about the middle, the stored left edge on top
    const turned = streams((await exportPdf(projectOf([photo(6)]))).bytes)
    expect(turned).toMatch(/\n0 1 -1 0 10 10 cm\n1 0 0 1 0 0 cm\n20 0 0 -10 -10 5 cm\n/)
    const mirrored = streams((await exportPdf(projectOf([photo(2)]))).bytes)
    expect(mirrored).toMatch(/\n1 0 0 1 10 10 cm\n-1 0 0 1 0 0 cm\n20 0 0 -10 -10 5 cm\n/)
  })

  it('a PNG is turned by its Exif orientation too', async () => {
    const png = fromBase64(PNG_1X1.split(',')[1]!)
    const exif = [77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]
    // after the signature and the header
    const turned = concat([png.subarray(0, 33), pngChunk('eXIf', exif), png.subarray(33)])
    const href = `data:image/png;base64,${toBase64(turned)}`
    const { bytes } = await exportPdf(projectOf([createImage({ href, width: 20, height: 20 })]))
    expect(streams(bytes)).toMatch(/\n0 1 -1 0 10 10 cm\n1 0 0 1 0 0 cm\n20 0 0 -20 -10 10 cm\n/)
  })

  it("a photo's camera data stays out of the PDF", async () => {
    // the JPEG with a comment segment after its first two bytes
    const bytes = atob(JPEG_2X1.split(',')[1]!)
    const noted = btoa(`${bytes.slice(0, 2)}\xff\xfe\0\x0dCAMERA-DATA${bytes.slice(2)}`)
    const href = `data:image/jpeg;base64,${noted}`
    const result = await exportPdf(
      projectOf([createImage({ id: 'j', href, width: 20, height: 20 })]),
    )
    expect(streams(result.bytes)).toMatch(/\/DCTDecode/)
    expect(streams(result.bytes)).not.toContain('CAMERA-DATA')
  })

  const drawn = async (body: string, options = {}, root = '') => {
    const { project } = importSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100" ${root}>${body}</svg>`,
    )
    const result = await exportPdf(project, options)
    return { ...result, content: streams(result.bytes) }
  }

  it('layers take fill rule, opacity and miter limit from the groups round them', async () => {
    const { content, exact } = await drawn(
      '<g fill-opacity="50%" stroke-miterlimit="10"><path d="M0 0H9V9Z" stroke="#000" stroke-opacity=".25"/></g>',
      {},
      'fill-rule="evenodd"',
    )
    expect(content).toMatch(/\bB\*/)
    expect(content).toContain('/ca 0.5')
    expect(content).toContain('/CA 0.25')
    expect(content).toContain('10 M')
    expect(exact).toBe(true)
  })

  it('a page is exact only when nothing was left out or simplified', async () => {
    const rect = '<rect width="9" height="9"/>'
    for (const [body, exact] of [
      [rect, true],
      [`<g opacity=".5">${rect}</g>`, true],
      // the two show through one another
      [`<g opacity=".5">${rect}${rect}</g>`, false],
      ['<rect width="9" height="9" style="mix-blend-mode:multiply"/>', false],
      ['<rect width="9" height="9" paint-order="stroke"/>', false],
      ['<rect width="9" height="9" paint-order="normal" style="cursor:pointer"/>', true],
      [
        `<filter id="f"><feGaussianBlur stdDeviation="2"/></filter><g filter="url(#f)">${rect}</g>`,
        false,
      ],
      ['<text>Name</text>', false],
      ['<rect width="9" height="9" transform="rotate(180)" transform-origin="5px 5px"/>', false],
      ['<path d="M0 0H90" stroke="red" pathLength="10" stroke-dasharray="5 5"/>', false],
      ['<path d="M0 0H90" stroke="red" pathLength="10"/>', true],
    ] as const)
      expect((await drawn(body)).exact, body).toBe(exact)
    for (const [root, exact] of [
      ['opacity=".5"', false],
      ['opacity="1"', true],
      ['clip-path="url(#cut)"', false],
      ['preserveAspectRatio="none"', true],
    ] as const)
      expect((await drawn(rect, {}, root)).exact, root).toBe(exact)
    const { project } = importSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 100" preserveAspectRatio="none">${rect}</svg>`,
    )
    expect((await exportPdf(project)).exact).toBe(false)
  })

  it('a plot of a hundred thousand points is written', async () => {
    const points = Array.from({ length: 132_000 }, (_, i) => ({ x: i / 1000, y: i % 90 }))
    const d = `M${points.map(({ x, y }) => `${x} ${y}`).join('L')}`
    const { bytes } = await exportPdf(projectOf([createPath({ id: 'plot', d })]))
    expect(bytes.length).toBeGreaterThan(1000)
  }, 60_000)

  it('on paper the drawing is fitted inside the margin, cut at its artboard', async () => {
    const { bytes, content } = await drawn('<circle r="150"/>', {
      paper: { size: 'a4', margin: 20.945 },
    })
    const page = (await PDFDocument.load(bytes)).getPage(0)
    expect([page.getWidth(), page.getHeight()]).toEqual([841.89, 595.28])
    expect(content).toMatch(/\n4 0 0 -4 20\.94\d* 497\.64 cm/)
    expect(content).toMatch(/0 0 200 100 re\s+W\s+n\b/)
  })

  it('svgToPdf gives no page for a drawing the import changed', async () => {
    const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`
    const paper = { pageSize: 'fit', margin: 10 } as const
    expect(await svgToPdf(svg('<path d="M0 0H9V9Z"/>'), 'a.svg', paper)).toBeInstanceOf(Uint8Array)
    for (const body of [
      '<path d="M0 0H9V9Z" fill="lab(50% 40 59)"/>',
      '<rect style="width:100px;height:50px"/>',
      '<rect width="9" height="9" style="transform:translateX(80px)"/>',
      '<text x="10 90" y="20">AB</text>',
      '<style>.a{stop-color:red}</style><linearGradient id="g"><stop class="a"/></linearGradient><path d="M0 0H9V9Z" fill="url(#g)"/>',
    ])
      expect(await svgToPdf(svg(body), 'a.svg', paper), body).toBe(null)
  })

  it('kept markup and other pictures are left out with a notice', async () => {
    const foreign = createForeign({ id: 'f', markup: '<filter id="x"/>' })
    const webp = createImage({ id: 'w', href: 'data:image/webp;base64,AAAA' })
    const png = createImage({ id: 'p', href: PNG_1X1, width: 20, height: 10 })
    const result = await exportPdf(projectOf([foreign, webp, png]))
    expect(result.notices.map((notice) => notice.key).sort()).toEqual([
      'export.pdf.keptMarkup',
      'export.pdf.pictures',
    ])
    expect(streams(result.bytes)).toMatch(/\/Subtype\s*\/Image/)
  })

  it('the PDF export leaves the mask layer out and says so', async () => {
    const photo = createRect({ id: 'photo', width: 10, height: 10 })
    const fade = createRect({ id: 'fade', width: 20, height: 20 })
    const project = projectOf([photo, fade])
    const masked = MakeMaskCommand(
      ['photo', 'fade'],
      createGroup({ id: 'm', name: 'Mask group' }),
      'alpha',
    ).apply(project)
    const result = await exportPdf(masked)
    expect(result.notices.map((notice) => notice.key)).toEqual(['export.pdf.keptMarkup'])
    const alone = await exportPdf(projectOf([photo]))
    const curves = (bytes: Uint8Array) => streams(bytes).match(/ [cl]\n/g)!.length
    expect(curves(result.bytes)).toBe(curves(alone.bytes))
  })
})
