// SPDX-License-Identifier: Apache-2.0
// An ornament piece is an image whose src is an SVG data URL (stylepick's engine,
// docs/spec/stylepick.md 5.8.6): it goes out as the PNG the host draws, with the SVG itself
// beside it as asvg:svgBlip, as generated icons do (docs/spec/pptx-mapping.md, Export).
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  type ShapeElement,
  type ArtboardDocument,
  type CanvasElement,
} from '@gladoffice/artboard/model'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportPptx, importPptx, loadDataUrl } from '../src/index'

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="80" height="80"><path d="M4 36V4H36" fill="none" stroke="#aa3322"/></svg>'
const SRC = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

const ornament = (): CanvasElement => ({
  ...createImage({ src: SRC, x: 40, y: 40, width: 80, height: 80 }),
  deco: 'ornament',
  ornamentKind: 'corner',
})

function deck(elements: CanvasElement[] = [ornament()]): ArtboardDocument {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Ornament' })
  const page = createPage()
  page.elements = elements
  doc.pages = [page]
  return doc
}

/** what the browser host does: every picture's PNG */
const loadImage = async () => ({ bytes: PNG, ext: 'png' })

const SVG_BLIP =
  /<a:blip r:embed="(rId\d+)">([\s\S]*?)<a:extLst><a:ext uri="\{96DAC541-7B7A-43D3-8B79-37D633B846F1\}"><asvg:svgBlip xmlns:asvg="http:\/\/schemas\.microsoft\.com\/office\/drawing\/2016\/SVG\/main" r:embed="(rId\d+)"\/><\/a:ext><\/a:extLst><\/a:blip>/g

/** each picture's blip on the first slide: the PNG's and the SVG's media parts, and what
 * lies between the blip's start and its extLst */
function blips(bytes: Uint8Array) {
  const zip = unzipSync(bytes)
  const xml = strFromU8(zip['ppt/slides/slide1.xml']!)
  const rels = strFromU8(zip['ppt/slides/_rels/slide1.xml.rels']!)
  const target = (id: string) => {
    const rel = new RegExp(`<Relationship [^>]*Id="${id}"[^>]*/>`).exec(rels)![0]
    expect(rel).toContain('/relationships/image"')
    return 'ppt/media/' + /Target="\.\.\/media\/([^"]+)"/.exec(rel)![1]
  }
  return {
    zip,
    found: [...xml.matchAll(SVG_BLIP)].map((m) => ({
      png: target(m[1]!),
      svg: target(m[3]!),
      effects: m[2]!,
    })),
  }
}

/** the SVG text a data URL carries, percent-encoded or base64 */
function svgText(src: string): string {
  const comma = src.indexOf(',')
  const body = src.slice(comma + 1)
  return /;base64$/.test(src.slice(0, comma))
    ? new TextDecoder().decode(Uint8Array.from(atob(body), (c) => c.charCodeAt(0)))
    : decodeURIComponent(body)
}

describe('SVG data-URL pictures', () => {
  it('are left to the host, which gives a PNG that is written as the picture', async () => {
    expect(await loadDataUrl(SRC)).toBeNull()
    const asked: string[] = []
    const { bytes, notice } = await exportPptx(deck(), {
      loadImage: async (src) => {
        asked.push(src)
        return { bytes: PNG, ext: 'png' }
      },
    })
    expect(asked).toEqual([SRC])
    expect(notice).toEqual([])
    const media = Object.keys(unzipSync(bytes)).filter((p) => p.startsWith('ppt/media/'))
    expect(media.some((p) => p.endsWith('.png'))).toBe(true)
    const back = (await importPptx(bytes)).doc
    expect(back.pages[0]!.elements.filter((e) => e.type === 'image')).toHaveLength(1)
  })

  it('without a host picture are reported, not dropped silently', async () => {
    const { notice } = await exportPptx(deck(), { loadImage: async () => null })
    expect(notice.map((n) => n.kind)).toEqual(['image-source'])
  })

  it('also carries the SVG itself as asvg:svgBlip', async () => {
    const { bytes, notice } = await exportPptx(deck(), { loadImage })
    expect(notice).toEqual([])
    const { zip, found } = blips(bytes)
    expect(found).toHaveLength(1)
    const [{ png, svg: part, effects }] = found as [(typeof found)[number]]
    expect(effects).toBe('')
    expect(png).toMatch(/\.png$/)
    expect(zip[png]).toEqual(PNG)
    expect(part).toMatch(/^ppt\/media\/image\d+\.svg$/)
    expect(strFromU8(zip[part]!)).toBe(svg)
    expect(strFromU8(zip['[Content_Types].xml']!)).toContain(
      '<Default Extension="svg" ContentType="image/svg+xml"/>',
    )
  })

  it('a generated icon carries its SVG as asvg:svgBlip', async () => {
    const markup = '<path d="M12 2l3 7h7l-6 4 2 7-6-4-6 4 2-7-6-4h7z"/>'
    const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 24 24" fill="none" stroke="#1d4ed8" stroke-width="2">${markup}</svg>`
    const el = createImage({
      name: 'Étoile',
      src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(icon)}`,
      width: 160,
      height: 160,
      naturalAspect: 1,
      generated: { kind: 'icon', name: 'star', markup, color: '#1d4ed8', strokeWidth: 2 },
    })
    const { zip, found } = blips((await exportPptx(deck([el]), { loadImage })).bytes)
    expect(found).toHaveLength(1)
    expect(strFromU8(zip[found[0]!.svg]!)).toBe(icon)
  })

  it('a recoloured SVG picture keeps a:extLst last in its blip', async () => {
    const el = { ...ornament(), recolor: { kind: 'grayscale' as const } }
    const { found } = blips((await exportPptx(deck([el]), { loadImage })).bytes)
    expect(found).toHaveLength(1)
    // the recolour effect first, the extension list last
    expect(found[0]!.effects).toBe('<a:grayscl/>')
  })

  it('export then import gives back the SVG, not the PNG', async () => {
    const { bytes } = await exportPptx(deck(), { loadImage })
    const [back] = (await importPptx(bytes)).doc.pages[0]!.elements
    expect(back?.type).toBe('image')
    const src = (back as { src: string }).src
    expect(src).toMatch(/^data:image\/svg\+xml[;,]/)
    expect(svgText(src)).toBe(svg)
  })

  it('a deck with SVG pictures validates', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    if (!xmllintAvailable()) return
    const base64 = createImage({
      src: `data:image/svg+xml;base64,${btoa(svg)}`,
      x: 400,
      y: 40,
      width: 80,
      height: 80,
    })
    const recoloured = { ...ornament(), recolor: { kind: 'grayscale' as const } }
    const { bytes } = await exportPptx(deck([ornament(), base64, recoloured]), { loadImage })
    const { zip, found } = blips(bytes)
    expect(found).toHaveLength(3)
    // the same SVG is one part
    expect(Object.keys(zip).filter((p) => p.endsWith('.svg'))).toHaveLength(1)
    expect(await validatePptx(bytes)).toEqual([])
  })
})

// A shape's picture fill and a page's background picture carry an SVG the same way, when
// stretched; a tiled one stays the PNG alone (docs/spec/pptx-mapping.md, Export).
describe('SVG picture fills and backgrounds', () => {
  const svgFill = (over: Partial<ShapeElement> = {}) =>
    createShape({ x: 600, fillImage: { src: SRC, mode: 'stretch' }, ...over })
  const svgBackground = (doc: ArtboardDocument, mode: 'stretch' | 'tile' = 'stretch') => {
    doc.pages[0]!.backgroundImage =
      mode === 'tile' ? { src: SRC, mode, tile: { width: 120, height: 120 } } : { src: SRC, mode }
    return doc
  }

  it("a shape's stretched SVG picture fill also carries the SVG as asvg:svgBlip", async () => {
    const { bytes, notice } = await exportPptx(deck([svgFill()]), { loadImage })
    expect(notice).toEqual([])
    const { zip, found } = blips(bytes)
    expect(found).toHaveLength(1)
    expect(strFromU8(zip['ppt/slides/slide1.xml']!)).toMatch(
      /<p:spPr>(?:(?!<\/p:spPr>)[\s\S])*<a:blipFill\b[^>]*><a:blip r:embed="rId\d+">(?:(?!<\/a:blip>)[\s\S])*<asvg:svgBlip /,
    )
    expect(zip[found[0]!.png]).toEqual(PNG)
    expect(strFromU8(zip[found[0]!.svg]!)).toBe(svg)
  })

  it('a stretched SVG page background also carries the SVG as asvg:svgBlip', async () => {
    const { bytes, notice } = await exportPptx(svgBackground(deck([])), { loadImage })
    expect(notice).toEqual([])
    const { zip, found } = blips(bytes)
    expect(found).toHaveLength(1)
    expect(strFromU8(zip['ppt/slides/slide1.xml']!)).toMatch(
      /<p:bg>(?:(?!<\/p:bg>)[\s\S])*<asvg:svgBlip /,
    )
    expect(strFromU8(zip[found[0]!.svg]!)).toBe(svg)
  })

  it('a translucent SVG fill and background keep alphaModFix before a:extLst', async () => {
    const doc = deck([svgFill({ opacity: 0.5 })])
    doc.pages[0]!.backgroundImage = { src: SRC, mode: 'stretch', transparency: 0.25 }
    const { found } = blips((await exportPptx(doc, { loadImage })).bytes)
    expect(found.map((f) => f.effects).sort()).toEqual([
      '<a:alphaModFix amt="50000"/>',
      '<a:alphaModFix amt="75000"/>',
    ])
  })

  it('a tiled SVG fill or background stays the PNG alone, and its tile size comes back', async () => {
    const tiled = svgFill({
      fillImage: { src: SRC, mode: 'tile', tile: { width: 60, height: 60 } },
    })
    const doc = svgBackground(deck([tiled]), 'tile')
    const { bytes } = await exportPptx(doc, { loadImage })
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
    expect(xml.match(/<a:tile /g)).toHaveLength(2)
    expect(xml).not.toContain('svgBlip')
    const back = (await importPptx(bytes)).doc.pages[0]!
    expect(back.backgroundImage).toMatchObject({ mode: 'tile', tile: { width: 120, height: 120 } })
    const [shape] = back.elements as ShapeElement[]
    expect(shape!.fillImage).toMatchObject({ mode: 'tile', tile: { width: 60, height: 60 } })
  })

  it('export then import gives back SVG fills and backgrounds, not their PNGs', async () => {
    const { bytes } = await exportPptx(svgBackground(deck([svgFill()])), { loadImage })
    const back = (await importPptx(bytes)).doc.pages[0]!
    expect(svgText(back.backgroundImage!.src)).toBe(svg)
    expect(back.backgroundImage!.mode).toBe('stretch')
    const [shape] = back.elements as ShapeElement[]
    expect(svgText(shape!.fillImage!.src)).toBe(svg)
    expect(shape!.fillImage!.mode).toBe('stretch')
  })

  it('a deck with SVG fills and backgrounds validates, one part for the same SVG', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const doc = svgBackground(deck([ornament(), svgFill({ opacity: 0.5 }), svgFill({ x: 900 })]))
    const { bytes } = await exportPptx(doc, { loadImage })
    const { zip, found } = blips(bytes)
    expect(found).toHaveLength(4)
    expect(Object.keys(zip).filter((p) => p.endsWith('.svg'))).toHaveLength(1)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
  })
})
