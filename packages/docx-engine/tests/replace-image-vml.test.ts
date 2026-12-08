// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseDocx, saveDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const NS =
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
  'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"'

const VML_PICT =
  '<w:pict><v:shape id="p1" type="#_x0000_t75" style="width:60pt;height:40pt">' +
  '<v:imagedata r:id="rId10" o:title="" croptop="10923f" cropleft="0.25"/></v:shape></w:pict>'

const DRAWING =
  '<w:drawing><wp:inline><wp:extent cx="762000" cy="508000"/><wp:docPr id="1" name="Picture 1"/>' +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  '<pic:pic><pic:blipFill><a:blip r:embed="rId10"/><a:srcRect t="16667" l="25000"/>' +
  '<a:stretch><a:fillRect/></a:stretch></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>'

const NEW_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

async function replacedPicture(runXml: string) {
  const opened = await parseDocx(
    await buildDocx({
      bodyXml: `<w:p><w:r>${runXml}</w:r></w:p>`,
      withImage: true,
      docRootExtraAttrs: NS,
    }),
  )
  const block = opened.blocks.find((b) => b.type === 'image')!
  expect(block.originalXml).toBeTruthy()
  const zip = await JSZip.loadAsync(
    await saveDocx(opened, [
      {
        kind: 'xml',
        xml: block.originalXml!,
        replaceImage: { base64: NEW_PNG, mime: 'image/png' },
      },
    ]),
  )
  const xml = await zip.file('word/document.xml')!.async('string')
  const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
  return { xml, rels }
}

describe('a replaced picture leaves no old bytes in its VML', () => {
  it('a cropped picture with a VML fallback keeps no uncropped bytes', async () => {
    const { xml, rels } = await replacedPicture(
      `<mc:AlternateContent><mc:Choice Requires="wps">${DRAWING}</mc:Choice>` +
        `<mc:Fallback>${VML_PICT}</mc:Fallback></mc:AlternateContent>`,
    )
    expect(xml).not.toContain('"rId10"')
    expect(rels).not.toContain('media/image1.png')
    const blipId = /<a:blip r:embed="(rId\d+)"/.exec(xml)?.[1]
    const vml = /<v:imagedata\b[^>]*>/.exec(xml)![0]
    expect(vml).toContain(`r:id="${blipId}"`)
    expect(vml).not.toMatch(/\bcrop(top|left|right|bottom)=/)
  })

  it('a cropped VML-only picture saves its cropped bytes', async () => {
    const { xml, rels } = await replacedPicture(VML_PICT)
    expect(xml).not.toContain('"rId10"')
    expect(rels).not.toContain('media/image1.png')
    const vml = /<v:imagedata\b[^>]*>/.exec(xml)![0]
    expect(vml).not.toMatch(/\bcrop(top|left|right|bottom)=/)
    const rId = /r:id="([^"]+)"/.exec(vml)![1]
    expect(rels).toMatch(new RegExp(`Id="${rId}"[^>]*Target="media/[^"]+\\.png"`))
  })
})
