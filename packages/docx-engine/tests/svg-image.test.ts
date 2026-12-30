// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseDocx, patchImageParagraphXml, saveDocx } from '../src/index'
import { buildDocx, TINY_PNG_BASE64 } from './helpers/build-docx'

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'

describe('new images with an SVG', () => {
  it('a new image with an SVG keeps it as an svgBlip over the PNG', async () => {
    const doc = await parseDocx(await buildDocx({ bodyXml: '<w:p/>' }))
    const saved = await saveDocx(doc, [
      {
        kind: 'image',
        image: {
          base64: TINY_PNG_BASE64,
          mime: 'image/png',
          svgBase64: btoa(SVG),
          widthPx: 100,
          heightPx: 60,
          altText: 'diagram',
        },
      },
    ])
    const zip = await JSZip.loadAsync(saved)
    const xml = await zip.file('word/document.xml')!.async('string')
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
    const types = await zip.file('[Content_Types].xml')!.async('string')
    const blip =
      /<a:blip r:embed="(rId\d+)"><a:extLst><a:ext uri="\{96DAC541-7B7A-43D3-8B79-37D633B846F1\}"><asvg:svgBlip xmlns:asvg="http:\/\/schemas.microsoft.com\/office\/drawing\/2016\/SVG\/main" r:embed="(rId\d+)"\/><\/a:ext><\/a:extLst><\/a:blip>/.exec(
        xml,
      )
    expect(blip).not.toBeNull()
    const target = (id: string) => new RegExp(`Id="${id}"[^>]*Target="([^"]+)"`).exec(rels)?.[1]
    expect(target(blip![1]!)).toMatch(/\.png$/)
    const svgPath = target(blip![2]!)
    expect(svgPath).toMatch(/^media\/.+\.svg$/)
    expect(await zip.file(`word/${svgPath}`)!.async('string')).toBe(SVG)
    expect(types).toContain('<Default Extension="svg" ContentType="image/svg+xml"/>')
  })
})

/** a document holding one new picture of SVG over the tiny PNG, opened again */
async function openedSvgPicture() {
  const doc = await parseDocx(await buildDocx({ bodyXml: '<w:p/>' }))
  const saved = await saveDocx(doc, [
    {
      kind: 'image',
      image: {
        base64: TINY_PNG_BASE64,
        mime: 'image/png',
        svgBase64: btoa(SVG),
        widthPx: 100,
        heightPx: 60,
      },
    },
  ])
  const opened = await parseDocx(saved)
  const block = opened.blocks.find((b) => b.type === 'image')!
  return { opened, block }
}

const decodeSvg = (dataUrl: string) => atob(dataUrl.slice(dataUrl.indexOf(',') + 1))

async function documentParts(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes)
  const xml = await zip.file('word/document.xml')!.async('string')
  const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
  const target = (id: string) => new RegExp(`Id="${id}"[^>]*Target="([^"]+)"`).exec(rels)?.[1]
  const svgIds = [...xml.matchAll(/<asvg:svgBlip\b[^>]*r:embed="(rId\d+)"/g)].map((m) => m[1]!)
  const blipId = /<a:blip r:embed="(rId\d+)"/.exec(xml)?.[1]
  return { zip, xml, target, svgIds, blipId }
}

describe('opened pictures with an SVG', () => {
  it('a picture with an svgBlip opens with its SVG beside the PNG', async () => {
    const { block } = await openedSvgPicture()
    expect(block.imageDataUrl).toMatch(/^data:image\/png;base64,/)
    expect(block.imageVectorUrl).toMatch(/^data:image\/svg\+xml;base64,/)
    expect(decodeSvg(block.imageVectorUrl!)).toBe(SVG)
  })

  it('a resized picture keeps its svgBlip', async () => {
    const { opened, block } = await openedSvgPicture()
    const xml = patchImageParagraphXml(block.originalXml!, { widthPx: 200, heightPx: 120 })
    const parts = await documentParts(await saveDocx(opened, [{ kind: 'xml', xml }]))
    expect(parts.svgIds).toHaveLength(1)
    expect(await parts.zip.file(`word/${parts.target(parts.svgIds[0]!)}`)!.async('string')).toBe(
      SVG,
    )
  })

  it('a replaced picture with an SVG writes a new svgBlip over the new PNG', async () => {
    const { opened, block } = await openedSvgPicture()
    const next = SVG.replace('<rect', '<rect fill="#ff0000"')
    const parts = await documentParts(
      await saveDocx(opened, [
        {
          kind: 'xml',
          xml: block.originalXml!,
          replaceImage: { base64: TINY_PNG_BASE64, mime: 'image/png', svgBase64: btoa(next) },
        },
      ]),
    )
    expect(parts.svgIds).toHaveLength(1)
    expect(parts.target(parts.blipId!)).toMatch(/\.png$/)
    expect(await parts.zip.file(`word/${parts.target(parts.svgIds[0]!)}`)!.async('string')).toBe(
      next,
    )
    // a raster replacement drops it
    const raster = await documentParts(
      await saveDocx(opened, [
        {
          kind: 'xml',
          xml: block.originalXml!,
          replaceImage: { base64: TINY_PNG_BASE64, mime: 'image/png' },
        },
      ]),
    )
    expect(raster.svgIds).toHaveLength(0)
  })
})
