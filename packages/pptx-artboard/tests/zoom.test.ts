// SPDX-License-Identifier: Apache-2.0
// Slide and section zooms in PowerPoint files (docs/spec/editors.md, Zoom).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createImage,
  createPage,
  type ImageElement,
} from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const png = `data:image/png;base64,${readFileSync(resolve(repo, 'apps/web/public/icon-192.png')).toString('base64')}`

describe('zoom', () => {
  it('zooms round-trip through PowerPoint as linked pictures', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Zooms' })
    doc.pages = [createPage(), createPage(), createPage()]
    const [a, b, c] = doc.pages.map((p) => p.id)
    doc.sections = [
      { id: 's1', name: 'Intro', start: a! },
      { id: 's2', name: 'Results', start: c! },
    ]
    const slide = createImage({ src: png, x: 100, y: 100, width: 320, height: 180 })
    slide.link = { page: b! }
    slide.zoom = { kind: 'slide', return: true }
    const section = createImage({ src: png, x: 500, y: 100, width: 320, height: 180 })
    section.link = { page: c! }
    section.zoom = { kind: 'section', section: 's2', return: true }
    doc.pages[0]!.elements.push(slide, section)
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
    expect(xml).toContain('name="Slide Zoom')
    expect(xml).toContain('ppaction://hlinksldjump')
    const { doc: back } = await importPptx(bytes)
    const [z1, z2] = back.pages[0]!.elements.filter((e) => e.type === 'image') as ImageElement[]
    expect(z1!.link).toEqual({ page: back.pages[1]!.id })
    expect(z1!.zoom).toEqual({ kind: 'slide' })
    const results = back.sections!.find((s) => s.name === 'Results')!
    expect(z2!.zoom).toEqual({ kind: 'section', section: results.id, return: true })
  })

  it('a PowerPoint slide zoom imports as a zoom', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Zoom' })
    doc.pages = [createPage(), createPage()]
    const pic = createImage({ src: png, x: 100, y: 100, width: 320, height: 180 })
    pic.link = { page: doc.pages[1]!.id }
    doc.pages[0]!.elements.push(pic)
    const zip = unzipSync((await exportPptx(doc)).bytes)
    const name = 'ppt/slides/slide1.xml'
    const xml = strFromU8(zip[name]!)
    const picXml = /<p:pic>[\s\S]*?<\/p:pic>/.exec(xml)![0]
    const frame =
      '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
      '<mc:Choice xmlns:pslz="http://schemas.microsoft.com/office/powerpoint/2016/slidezoom" Requires="pslz">' +
      '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="Folienzoom 8"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
      '<p:xfrm><a:off x="635000" y="635000"/><a:ext cx="2032000" cy="1143000"/></p:xfrm>' +
      '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/powerpoint/2016/slidezoom">' +
      '<pslz:sldZm><pslz:sldZmObj sldId="257" cId="0"><pslz:zmPr id="{00000000-0000-0000-0000-000000000001}" returnToParent="1" transitionDur="1000"/></pslz:sldZmObj></pslz:sldZm>' +
      '</a:graphicData></a:graphic></p:graphicFrame></mc:Choice>' +
      `<mc:Fallback>${picXml.replace(/name="[^"]*"/, 'name="Folienzoom 8"')}</mc:Fallback></mc:AlternateContent>`
    zip[name] = strToU8(xml.replace(picXml, frame))
    const { doc: back } = await importPptx(zipSync(zip))
    const zoom = back.pages[0]!.elements.find((e) => e.type === 'image') as ImageElement
    expect(zoom.link).toEqual({ page: back.pages[1]!.id })
    expect(zoom.zoom).toEqual({ kind: 'slide', return: true })
  })
})
