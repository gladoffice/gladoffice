// SPDX-License-Identifier: Apache-2.0
import { DOMParser } from '@xmldom/xmldom'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createImage,
  createShape,
  parseGladOfficeFile,
  recolorFilter,
  serializeDoc,
  type ImageElement,
  type ImageRecolor,
} from '@gladoffice/artboard/model'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'

const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII='
const effects: { xml: string; value: ImageRecolor }[] = [
  { xml: '<a:grayscl/>', value: { kind: 'grayscale' } },
  {
    xml: '<a:duotone><a:srgbClr val="102030"/><a:srgbClr val="AABBCC"/></a:duotone>',
    value: { kind: 'duotone', colors: ['#102030', '#aabbcc'] },
  },
  {
    xml: '<a:duotone><a:srgbClr val="000000"/><a:srgbClr val="FFFFFF"/></a:duotone>',
    value: { kind: 'duotone', colors: ['#000000', '#ffffff'] },
  },
  { xml: '<a:biLevel thresh="37500"/>', value: { kind: 'biLevel', threshold: 0.375 } },
  {
    xml: '<a:clrChange><a:clrFrom><a:srgbClr val="FFFFFF"/></a:clrFrom><a:clrTo><a:srgbClr val="112233"><a:alpha val="0"/></a:srgbClr></a:clrTo></a:clrChange>',
    value: { kind: 'clrChange', from: '#ffffff', to: '#11223300', useA: true },
  },
  {
    xml: '<a:clrChange useA="false"><a:clrFrom><a:srgbClr val="123456"><a:alpha val="50196"/></a:srgbClr></a:clrFrom><a:clrTo><a:srgbClr val="654321"><a:alpha val="25098"/></a:srgbClr></a:clrTo></a:clrChange>',
    value: { kind: 'clrChange', from: '#12345680', to: '#65432140', useA: false },
  },
]

async function fixture(items = effects) {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = items.map((_, index) =>
    createImage({ src: png, x: index * 100, width: 80, height: 80, naturalAspect: 1 }),
  )
  doc.pages[0]!.elements.push(createShape({ fill: '#123456' }))
  const zip = await JSZip.loadAsync((await exportPptx(doc)).bytes)
  const name = 'ppt/slides/slide1.xml'
  let index = 0
  zip.file(
    name,
    (await zip.file(name)!.async('string')).replace(
      /<a:blip\b([^>]*?)\/>/g,
      (_, attrs: string) => `<a:blip${attrs}>${items[index++]!.xml}</a:blip>`,
    ),
  )
  expect(index).toBe(items.length)
  return zip.generateAsync({ type: 'uint8array' })
}
const pictures = (doc: Awaited<ReturnType<typeof importPptx>>['doc']) =>
  doc.pages[0]!.elements.filter((el): el is ImageElement => el.type === 'image')
const slideXml = async (bytes: Uint8Array) =>
  (await JSZip.loadAsync(bytes)).file('ppt/slides/slide1.xml')!.async('string')

describe('picture recolour', () => {
  it('picture recolour effects import, export and import again unchanged', async () => {
    const first = await importPptx(await fixture())
    expect(pictures(first.doc).map((el) => el.recolor)).toEqual(effects.map((el) => el.value))
    const out = await exportPptx(first.doc)
    expect(out.notice).toEqual([])
    if (xmllintAvailable()) expect(await validatePptx(out.bytes)).toEqual([])
    const second = await importPptx(out.bytes)
    expect(pictures(second.doc).map((el) => el.recolor)).toEqual(effects.map((el) => el.value))
    const xml = await slideXml(out.bytes)
    expect(xml).toContain('<a:grayscl/>')
    expect(xml).toContain('<a:biLevel thresh="37500"/>')
    expect(xml).toContain('<a:clrChange useA="0">')
    expect(xml).toContain('<a:alpha val="0"/>')
  })

  it('a brightness or contrast is reported, and stays in the file of an unchanged picture', async () => {
    const xml = '<a:lum bright="30000" contrast="-20000"/>'
    const bytes = await fixture([{ xml, value: effects[0]!.value }])
    const { doc, source, report } = await importPptx(bytes)
    expect(JSON.stringify(report)).toContain('picture.recolor')
    const base = { bytes, source, snapshot: structuredClone(doc) }
    doc.pages[0]!.elements.at(-1)!.x += 10
    expect(await slideXml((await savePptxOnto(doc, base)).bytes)).toContain(xml)
  })

  it('picture recolour survives the native document format', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages[0]!.elements = effects.map(({ value }) => createImage({ src: png, recolor: value }))
    expect(pictures(parseGladOfficeFile(serializeDoc(doc))).map((el) => el.recolor)).toEqual(
      effects.map(({ value }) => value),
    )
  })

  it('mixed-type duotone endpoints keep their source order', async () => {
    for (const [first, second] of [
      ['<a:srgbClr val="FFFFFF"/>', '<a:prstClr val="black"/>'],
      ['<a:sysClr val="window" lastClr="FFFFFF"/>', '<a:srgbClr val="000000"/>'],
      ['<a:schemeClr val="lt1"/>', '<a:prstClr val="black"/>'],
      ['<a:srgbClr val="FFFFFF"/>', '<a:schemeClr val="dk1"/>'],
    ]) {
      const value: ImageRecolor = { kind: 'duotone', colors: ['#ffffff', '#000000'] }
      const bytes = await fixture([{ xml: `<a:duotone>${first}${second}</a:duotone>`, value }])
      const { doc } = await importPptx(bytes)
      expect(pictures(doc)[0]!.recolor).toEqual(value)
      expect(pictures((await importPptx((await exportPptx(doc)).bytes)).doc)[0]!.recolor).toEqual(
        value,
      )
    }
  })

  it('mixed-type duotone matching distinguishes colour alpha', async () => {
    const value: ImageRecolor = { kind: 'duotone', colors: ['#ffffff80', '#ffffff'] }
    const xml =
      '<a:duotone><a:prstClr val="white"><a:alpha val="50196"/></a:prstClr><a:srgbClr val="FFFFFF"/></a:duotone>'
    const { doc } = await importPptx(await fixture([{ xml, value }]))
    expect(pictures(doc)[0]!.recolor).toEqual(value)
    expect(pictures((await importPptx((await exportPptx(doc)).bytes)).doc)[0]!.recolor).toEqual(
      value,
    )
  })

  it('grayscale stays distinct from a black-to-white duotone', async () => {
    const { doc } = await importPptx(await fixture([effects[0]!, effects[2]!]))
    expect(pictures(doc).map((el) => el.recolor?.kind)).toEqual(['grayscale', 'duotone'])
  })

  it('colour change defaults useA to true and preserves explicit false', async () => {
    for (const attr of [
      '',
      ' useA="true"',
      ' useA="1"',
      ' useA="false"',
      ' useA="0"',
      ' useA=" false "',
      ' useA=" 0 "',
      ' useA="&#32;false&#32;"',
    ]) {
      const xml = effects[4]!.xml.replace('<a:clrChange>', `<a:clrChange${attr}>`)
      const { doc } = await importPptx(await fixture([{ xml, value: effects[4]!.value }]))
      expect(pictures(doc)[0]!.recolor).toMatchObject({
        kind: 'clrChange',
        useA: !/false|0/.test(attr),
      })
    }
  })

  it('recolour effects survive editing and clearing a picture', async () => {
    const original = await fixture()
    const { doc, source } = await importPptx(original)
    const base = { bytes: original, source, snapshot: structuredClone(doc) }
    const images = pictures(doc)
    images[0]!.x += 30
    images[1]!.recolor = { kind: 'biLevel', threshold: 0.81234 }
    delete images[2]!.recolor
    const saved = await savePptxOnto(doc, base)
    const back = pictures((await importPptx(saved.bytes)).doc)
    expect(back[0]!.recolor).toEqual({ kind: 'grayscale' })
    expect(back[1]!.recolor).toEqual({ kind: 'biLevel', threshold: 0.81234 })
    expect(back[2]!.recolor).toBeUndefined()
  })

  it('untouched recoloured pictures keep their original bytes when a sibling changes', async () => {
    const original = await fixture()
    const { doc, source } = await importPptx(original)
    const base = { bytes: original, source, snapshot: structuredClone(doc) }
    const unchanged = await savePptxOnto(doc, base)
    expect(await slideXml(unchanged.bytes)).toBe(await slideXml(original))
    doc.pages[0]!.elements.at(-1)!.x += 100
    const changed = await savePptxOnto(doc, base)
    const pictureXml = (xml: string) => xml.match(/<p:pic\b[\s\S]*?<\/p:pic>/g)
    expect(pictureXml(await slideXml(changed.bytes))).toEqual(pictureXml(await slideXml(original)))
  })
})

/** Evaluate the filter's SVG primitives on one unpremultiplied sRGB pixel. */
type Pixel = [number, number, number, number]
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const parser = new DOMParser()
function apply(xml: string, pixel: Pixel): Pixel {
  const root = parser.parseFromString(xml, 'image/svg+xml').documentElement!
  expect(root.tagName).toBe('filter')
  expect(root.getAttribute('color-interpolation-filters')).toBe('sRGB')
  const results: Record<string, Pixel> = { SourceGraphic: pixel, SourceAlpha: [0, 0, 0, pixel[3]] }
  let last = pixel
  const input = (node: Element, attr = 'in') => results[node.getAttribute(attr) ?? ''] ?? last
  for (const node of Array.from(root.childNodes).filter(
    (n) => n.nodeType === 1,
  ) as unknown as Element[]) {
    const p = input(node)
    if (node.tagName === 'feColorMatrix') {
      const m = node.getAttribute('values')!.trim().split(/\s+/).map(Number)
      expect(m).toHaveLength(20)
      last = [0, 1, 2, 3].map((row) =>
        clamp(p.reduce((v, channel, col) => v + channel * m[row * 5 + col]!, m[row * 5 + 4]!)),
      ) as Pixel
    } else if (node.tagName === 'feComponentTransfer') {
      last = p.map((v, i) => {
        const fn = node.getElementsByTagName(`feFunc${'RGBA'[i]}`)[0]
        if (!fn) return v
        const type = fn.getAttribute('type')
        if (type === 'linear')
          return clamp(
            v * Number(fn.getAttribute('slope') ?? 1) + Number(fn.getAttribute('intercept') ?? 0),
          )
        const table = fn.getAttribute('tableValues')!.split(/\s+/).map(Number)
        if (type === 'discrete')
          return table[Math.min(table.length - 1, Math.floor(v * table.length))]!
        const at = v * (table.length - 1)
        const lo = Math.floor(at)
        return table[lo]! + (table[Math.min(lo + 1, table.length - 1)]! - table[lo]!) * (at - lo)
      }) as Pixel
    } else if (node.tagName === 'feFlood') {
      const color = node.getAttribute('flood-color')!
      last = [1, 3, 5]
        .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
        .concat(Number(node.getAttribute('flood-opacity') ?? 1)) as Pixel
    } else if (node.tagName === 'feComposite') {
      const q = input(node, 'in2')
      const factor = node.getAttribute('operator') === 'in' ? q[3] : 1 - q[3]
      last = [p[0], p[1], p[2], p[3] * factor]
    } else if (node.tagName === 'feMerge') {
      last = [0, 0, 0, 0]
      for (const merge of Array.from(node.getElementsByTagName('feMergeNode'))) {
        const p = input(merge)
        const alpha = p[3] + last[3] * (1 - p[3])
        last = [
          ...[0, 1, 2].map((i) =>
            alpha ? (p[i]! * p[3] + last[i]! * last[3] * (1 - p[3])) / alpha : 0,
          ),
          alpha,
        ] as Pixel
      }
    } else throw new Error(`Unexpected SVG primitive ${node.tagName}`)
    const result = node.getAttribute('result')
    if (result) results[result] = last
  }
  return last
}
function near(actual: Pixel, expected: Pixel) {
  actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 6))
}

describe('recolorFilter', () => {
  it('recolorFilter gives a grayscale matrix for grayscl', () => {
    const xml = recolorFilter({ kind: 'grayscale' })
    expect(xml).toContain('<feColorMatrix')
    near(apply(xml, [1, 0, 0, 0.4]), [0.299, 0.299, 0.299, 0.4])
    near(apply(xml, [0, 1, 0, 1]), [0.587, 0.587, 0.587, 1])
  })

  it('recolorFilter gives a duotone ramp from its two colours', () => {
    const xml = recolorFilter({ kind: 'duotone', colors: ['#ff0000', '#0000ff'] })
    expect(xml).toContain('<feComponentTransfer')
    near(apply(xml, [0, 0, 0, 0.4]), [1, 0, 0, 0.4])
    near(apply(xml, [1, 1, 1, 1]), [0, 0, 1, 1])
    near(apply(xml, [0.5, 0.5, 0.5, 1]), [0.5, 0, 0.5, 1])
  })

  it('recolorFilter gives a biLevel threshold with an inclusive white boundary', () => {
    for (const threshold of [0, 0.375, 0.81234, 1]) {
      const xml = recolorFilter({ kind: 'biLevel', threshold })
      if (threshold > 0)
        near(
          apply(xml, [threshold - 0.00001, threshold - 0.00001, threshold - 0.00001, 0.5]),
          [0, 0, 0, 0.5],
        )
      near(apply(xml, [threshold, threshold, threshold, 0.5]), [1, 1, 1, 0.5])
    }
  })

  it('recolorFilter gives a clrChange mask that compares complete pixels', () => {
    const xml = recolorFilter({ kind: 'clrChange', from: '#123456', to: '#ff0000', useA: false })
    const rgb = [0x12 / 255, 0x34 / 255, 0x56 / 255] as const
    near(apply(xml, [...rgb, 0.5]), [1, 0, 0, 0.5])
    near(apply(xml, [rgb[0], rgb[1], 0x57 / 255, 0.5]), [rgb[0], rgb[1], 0x57 / 255, 0.5])
  })

  it('recolorFilter honours useA when matching and replacing alpha', () => {
    const effect: ImageRecolor = {
      kind: 'clrChange',
      from: '#ffffff80',
      to: '#ff000040',
      useA: true,
    }
    const xml = recolorFilter(effect)
    near(apply(xml, [1, 1, 1, 128 / 255]), [1, 0, 0, 64 / 255])
    near(apply(xml, [1, 1, 1, 1]), [1, 1, 1, 1])
    near(apply(recolorFilter({ ...effect, useA: false }), [1, 1, 1, 1]), [1, 0, 0, 1])
    expect(apply(recolorFilter({ ...effect, to: '#ffffff00' }), [1, 1, 1, 128 / 255])[3]).toBe(0)
  })

  it('recolorFilter rejects invalid parameters without emitting unsafe XML', () => {
    expect(recolorFilter(undefined)).toBe('')
    expect(recolorFilter({ kind: 'duotone', colors: ['"/><script/>', '#000000'] })).toBe('')
    for (const threshold of [Number.NaN, Infinity, -0.1, 1.1])
      expect(recolorFilter({ kind: 'biLevel', threshold })).toBe('')
    for (const malformed of [
      { kind: 'duotone' },
      { kind: 'duotone', colors: [0, 1] },
      { kind: 'clrChange', from: 5, to: '#ffffff', useA: true },
    ])
      expect(recolorFilter(malformed as ImageRecolor)).toBe('')
    expect(recolorFilter({ kind: 'clrChange', from: '#ffffff', to: 'red', useA: true })).toBe('')
  })
})
