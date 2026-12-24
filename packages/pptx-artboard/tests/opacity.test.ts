// SPDX-License-Identifier: Apache-2.0
// A translucent picture, and a translucent shape's picture fill, keep their opacity in a
// .pptx as the blip's alphaModFix (docs/spec/pptx-mapping.md, Export).
import {
  createDocument,
  createImage,
  createShape,
  createText,
  textureFill,
  type ArtboardDocument,
  type CanvasElement,
  type GroupElement,
  type ImageElement,
} from '@gladoffice/artboard/model'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportPptx, importPptx, loadDataUrl, type LoadImage } from '../src/index'

const WOOD = textureFill({
  kind: 'wood',
  seed: 1,
  scale: 1,
  contrast: 0.5,
  blend: 'multiply',
  opacity: 0.6,
  base: '#a0703c',
})

const PNG_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="80" height="80"><path d="M4 36V4H36" fill="none" stroke="#aa3322"/></svg>'
const SVG_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

/** what the browser host does: data URLs as they are, an SVG as its PNG */
const loadImage: LoadImage = async (src) =>
  src.startsWith('data:image/svg+xml') ? loadDataUrl(PNG_URL) : loadDataUrl(src)

function deck(elements: CanvasElement[]): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Opacity' })
  doc.pages[0]!.elements = elements
  return doc
}

const slideXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)

/** every blip on the slide, as written */
const blipsOf = (xml: string) =>
  [...xml.matchAll(/<a:blip\b[^>]*?(?:\/>|>[\s\S]*?<\/a:blip>)/g)].map((m) => m[0])

const picture = (over: Partial<ImageElement>) =>
  createImage({ src: PNG_URL, x: 40, y: 40, width: 200, height: 200, ...over })

describe('opacity in PowerPoint', () => {
  it('a translucent picture writes its opacity as alphaModFix in its blip', async () => {
    const { bytes } = await exportPptx(deck([picture({ opacity: 0.4 })]), { loadImage })
    const [blip] = blipsOf(slideXml(bytes))
    expect(blip).toMatch(/^<a:blip r:embed="rId\d+"><a:alphaModFix amt="40000"\/><\/a:blip>$/)
  })

  it('an opaque picture writes no alphaModFix', async () => {
    const { bytes } = await exportPptx(deck([picture({})]), { loadImage })
    expect(slideXml(bytes)).not.toContain('alphaModFix')
  })

  it('a translucent recoloured SVG picture keeps its effects before a:extLst', async () => {
    const el = picture({ src: SVG_URL, opacity: 0.5, recolor: { kind: 'grayscale' } })
    const { bytes } = await exportPptx(deck([el]), { loadImage })
    const [blip] = blipsOf(slideXml(bytes))
    const effects = /^<a:blip r:embed="rId\d+">([\s\S]*?)<a:extLst>/.exec(blip!)?.[1]
    expect(effects?.split('/>').filter(Boolean).sort()).toEqual([
      '<a:alphaModFix amt="50000"',
      '<a:grayscl',
    ])
    expect(blip).toMatch(/<asvg:svgBlip [^>]*\/><\/a:ext><\/a:extLst><\/a:blip>$/)
  })

  it('a translucent picture comes back with its opacity, an SVG one as its SVG', async () => {
    const { bytes } = await exportPptx(
      deck([picture({ opacity: 0.4 }), picture({ x: 400, src: SVG_URL, opacity: 0.75 })]),
      { loadImage },
    )
    const back = (await importPptx(bytes)).doc.pages[0]!.elements as ImageElement[]
    expect(back.map((e) => e.opacity)).toEqual([0.4, 0.75])
    expect(back[1]!.src).toMatch(/^data:image\/svg\+xml[;,]/)
  })

  it("a group's opacity reaches the pictures in it", async () => {
    const group: GroupElement = {
      ...picture({}),
      type: 'group',
      opacity: 0.5,
      children: [picture({ x: 0, y: 0, opacity: 0.8 })],
    } as unknown as GroupElement
    const { bytes } = await exportPptx(deck([group]), { loadImage })
    expect(blipsOf(slideXml(bytes))[0]).toContain('<a:alphaModFix amt="40000"/>')
  })

  it("a shape's opacity reaches its picture fill, with the fill's own transparency", async () => {
    const shape = createShape({
      fillImage: { ...WOOD, transparency: 0.4 },
      opacity: 0.5,
    })
    const { bytes } = await exportPptx(deck([shape]), { loadImage })
    const [blip] = blipsOf(slideXml(bytes))
    expect(blip).toContain('<a:alphaModFix amt="30000"/>')
    // it comes back as the fill's transparency, which draws the same
    const [back] = (await importPptx(bytes)).doc.pages[0]!.elements
    expect(back?.type === 'shape' && back.fillImage?.transparency).toBe(0.7)
  })

  it("a translucent text box fades its letters, and a run's own translucent colour stays", async () => {
    const paragraphs = [{ runs: [{ text: 'Half' }, { text: 'Less', color: '#ff000080' }] }]
    const half = createText({ text: 'HalfLess', color: '#336699', opacity: 0.5 })
    const { bytes } = await exportPptx(deck([half, createText({ text: 'HalfLess', paragraphs })]))
    const alphas = [...slideXml(bytes).matchAll(/<a:srgbClr val="(\w+)"><a:alpha val="(\d+)"\/>/g)]
    expect(alphas.map((m) => [m[1]!.toLowerCase(), Math.round(Number(m[2]) / 1000)])).toEqual([
      ['336699', 50],
      ['ff0000', 50],
    ])
    // it comes back as the colour's transparency, which draws the same
    const [back] = (await importPptx(bytes)).doc.pages[0]!.elements
    expect(back?.type === 'text' && back.color).toMatch(
      /^(#33669980|rgba\(51, ?102, ?153, ?0?\.50?\d*\))$/,
    )
  })

  it('a deck with translucent pictures and fills validates', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    if (!xmllintAvailable()) return
    const { bytes } = await exportPptx(
      deck([
        picture({ opacity: 0.4 }),
        picture({ x: 400, src: SVG_URL, opacity: 0.5, recolor: { kind: 'grayscale' } }),
        createShape({ x: 800, fillImage: WOOD, opacity: 0.5 }),
      ]),
      { loadImage },
    )
    expect(blipsOf(slideXml(bytes)).filter((b) => b.includes('alphaModFix'))).toHaveLength(3)
    expect(await validatePptx(bytes)).toEqual([])
  })
})
