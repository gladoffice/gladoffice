// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseDocx, saveDocx } from '../src/index'
import { buildDocx, TINY_PNG_BASE64 } from './helpers/build-docx'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'

describe('new images with an SVG', () => {
  it('a new image with an SVG keeps it as an svgBlip over the PNG', async () => {
    const doc = await parseDocx(await buildDocx({ bodyXml: '<w:p/>' }))
    const saved = await saveDocx(doc, [
      {
        kind: 'image',
        image: {
          base64: TINY_PNG_BASE64,
          mime: 'image/png',
          svg: btoa(SVG),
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
    const blip = /<a:blip r:embed="(rId\d+)"><a:extLst><a:ext uri="\{96DAC541-7B7A-43D3-8B79-37D633B846F1\}"><asvg:svgBlip xmlns:asvg="http:\/\/schemas.microsoft.com\/office\/drawing\/2016\/SVG\/main" r:embed="(rId\d+)"\/><\/a:ext><\/a:extLst><\/a:blip>/.exec(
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
