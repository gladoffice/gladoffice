// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { onPicture, parseDocx, patchImageParagraphXml, saveDocx } from '../src/index'
import { buildDocx, type BuildDocxOptions } from './helpers/build-docx'

const NS =
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" ' +
  'xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing" ' +
  'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"'

const vmlPict = (
  imagedata = '<v:imagedata r:id="rId10" o:title="" croptop="10923f" cropleft="0.25"/>',
) =>
  `<w:pict><v:shape id="p1" type="#_x0000_t75" style="width:60pt;height:40pt">${imagedata}</v:shape></w:pict>`

const drawing = (before = '', blip = '<a:blip r:embed="rId10"/>') =>
  '<w:drawing><wp:inline><wp:extent cx="762000" cy="508000"/><wp:docPr id="1" name="Picture 1"/>' +
  before +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  `<pic:pic><pic:blipFill>${blip}<a:srcRect t="16667" l="25000"/>` +
  '<a:stretch><a:fillRect/></a:stretch></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>'

const withFallback = (choice: string, fallback: string) =>
  `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${choice}</mc:Choice>` +
  `<mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent></w:r>`

const NEW_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

async function replacedPicture(
  runsXml: string,
  patch = (xml: string) => xml,
  extra: Partial<BuildDocxOptions> = {},
) {
  const opened = await parseDocx(
    await buildDocx({
      bodyXml: `<w:p>${runsXml}</w:p>`,
      withImage: true,
      docRootExtraAttrs: NS,
      ...extra,
    }),
  )
  const block = opened.blocks.find((b) => b.type === 'image')!
  expect(block.originalXml).toBeTruthy()
  const saved = await saveDocx(opened, [
    {
      kind: 'xml',
      xml: patch(block.originalXml!),
      replaceImage: { base64: NEW_PNG, mime: 'image/png' },
    },
  ])
  const zip = await JSZip.loadAsync(saved)
  const xml = await zip.file('word/document.xml')!.async('string')
  const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
  const vml = /<v:imagedata\b[^>]*>/.exec(xml)![0]
  const vmlTarget = new RegExp(`Id="${/r:id="([^"]+)"/.exec(vml)![1]}"[^>]*Target="([^"]+)"`).exec(
    rels,
  )![1]!
  const vmlBytes = await zip.file(`word/${vmlTarget}`)!.async('base64')
  return { saved, zip, xml, rels, vml, vmlBytes }
}

function expectNoOldBytes(r: Awaited<ReturnType<typeof replacedPicture>>) {
  expect(r.xml).not.toMatch(/["']rId10["']/)
  expect(r.rels).not.toContain('media/image1.png')
  expect(r.zip.file('word/media/image1.png')).toBeNull()
  expect(r.vml).not.toMatch(/\b(crop(top|left|right|bottom)|r:pict)\s*=/)
  expect(r.vmlBytes).toBe(NEW_PNG)
}

describe('a replaced picture leaves no old bytes in its VML', () => {
  it('a cropped picture with a VML fallback keeps no uncropped bytes', async () => {
    const r = await replacedPicture(withFallback(drawing(), vmlPict()))
    expectNoOldBytes(r)
    expect(r.vml).toContain(`r:id="${/<a:blip r:embed="(rId\d+)"/.exec(r.xml)![1]}"`)
  })

  it('a VML fallback is re-pointed past a nested choice and with single quotes', async () => {
    const inner =
      '<mc:AlternateContent><mc:Choice Requires="wp14"><wp14:sizeRelH relativeFrom="page"/>' +
      '</mc:Choice></mc:AlternateContent>'
    const r = await replacedPicture(
      withFallback(
        drawing(inner),
        vmlPict(`<v:imagedata r:id = 'rId10' r:pict='rId10' cropleft='0.5'/>`),
      ),
    )
    expectNoOldBytes(r)
  })

  it('a cropped VML-only picture saves its cropped bytes', async () => {
    expectNoOldBytes(await replacedPicture(`<w:r>${vmlPict()}</w:r>`))
  })

  it('a replaced picture drops the artistic effect layer that holds the old picture', async () => {
    const blip =
      '<a:blip r:embed="rId10"><a:extLst><a:ext uri="{BEBA8EAE-BF5A-486C-A8C5-ECC9F3942E4B}">' +
      '<a14:imgProps xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main">' +
      '<a14:imgLayer r:embed="rId11"/></a14:imgProps></a:ext></a:extLst></a:blip>'
    const r = await replacedPicture(withFallback(drawing('', blip), vmlPict()), undefined, {
      extraRels:
        '<Relationship Id="rId11" Type="http://schemas.microsoft.com/office/2007/relationships/hdphoto" Target="media/hdphoto1.wdp"/>',
      binaryParts: [
        {
          path: 'word/media/hdphoto1.wdp',
          base64: NEW_PNG,
          extension: 'wdp',
          contentType: 'image/vnd.ms-photo',
        },
      ],
    })
    expectNoOldBytes(r)
    expect(r.xml).not.toContain('imgProps')
    expect(r.zip.file('word/media/hdphoto1.wdp')).toBeNull()
  })

  it('a VML stamp beside a photo is the picture replaced and resized, the photo stays', async () => {
    for (const order of ['photo first', 'stamp first']) {
      const photo = `<w:r>${drawing('', '<a:blip r:embed="rId12"/>')}</w:r>`
      const stamp = `<w:r>${vmlPict()}</w:r>`
      const opened = await parseDocx(
        await buildDocx({
          bodyXml: `<w:p>${order === 'photo first' ? photo + stamp : stamp + photo}</w:p>`,
          withImage: true,
          docRootExtraAttrs: NS,
          extraRels:
            '<Relationship Id="rId12" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/photo.png"/>',
          binaryParts: [
            {
              path: 'word/media/photo.png',
              base64: NEW_PNG,
              extension: 'png',
              contentType: 'image/png',
            },
          ],
        }),
      )
      const block = opened.blocks.find((b) => b.type === 'image')!
      expect(block.imageRId, order).toBe('rId10')
      const saved = await saveDocx(opened, [
        {
          kind: 'xml',
          xml: onPicture(block.originalXml!, block.imageRId, (xml) =>
            patchImageParagraphXml(xml, { widthPx: 80, heightPx: 80 }),
          ),
          replaceImage: { base64: NEW_PNG, mime: 'image/png', rId: block.imageRId },
        },
      ])
      const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
      expect(xml, order).toContain('<a:blip r:embed="rId12"/>')
      expect(xml, order).toContain('<wp:extent cx="762000" cy="508000"/>')
      expect(xml, order).toContain('style="width:60pt;height:60pt"')
      expect(xml, order).not.toMatch(/["']rId10["']/)
    }
  })

  it('of two pictures in one run, only the one opened is replaced', async () => {
    for (const order of ['photo first', 'stamp first']) {
      const photo = drawing('', '<a:blip r:embed="rId12"/>')
      const opened = await parseDocx(
        await buildDocx({
          bodyXml: `<w:p><w:r>${order === 'photo first' ? photo + vmlPict() : vmlPict() + photo}</w:r></w:p>`,
          withImage: true,
          docRootExtraAttrs: NS,
          extraRels:
            '<Relationship Id="rId12" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/photo.png"/>',
          binaryParts: [
            {
              path: 'word/media/photo.png',
              base64: NEW_PNG,
              extension: 'png',
              contentType: 'image/png',
            },
          ],
        }),
      )
      const block = opened.blocks.find((b) => b.type === 'image')!
      const other = block.imageRId === 'rId12' ? 'rId10' : 'rId12'
      const saved = await saveDocx(opened, [
        {
          kind: 'xml',
          xml: onPicture(block.originalXml!, block.imageRId, (xml) =>
            patchImageParagraphXml(xml, { widthPx: 80, heightPx: 80 }),
          ),
          replaceImage: { base64: NEW_PNG, mime: 'image/png', rId: block.imageRId },
        },
      ])
      const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
      expect(xml, order).toMatch(new RegExp(`["']${other}["']`))
      expect(xml, order).not.toMatch(new RegExp(`["']${block.imageRId}["']`))
      // the other one keeps its size
      expect(xml, order).toContain(
        other === 'rId12' ? '<wp:extent cx="762000" cy="508000"/>' : 'width:60pt;height:40pt',
      )
    }
  })

  it("a VML stamp sharing its image with a neighbour's fallback is the one replaced and resized", async () => {
    // the photo's VML fallback names the stamp's image (rId10)
    const photo = withFallback(drawing('', '<a:blip r:embed="rId12"/>'), vmlPict())
    const stamp = `<w:r>${vmlPict().replace('p1', 'p2')}</w:r>`
    const opened = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p>${photo}${stamp}</w:p>`,
        withImage: true,
        docRootExtraAttrs: NS,
        extraRels:
          '<Relationship Id="rId12" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/photo.png"/>',
        binaryParts: [
          {
            path: 'word/media/photo.png',
            base64: NEW_PNG,
            extension: 'png',
            contentType: 'image/png',
          },
        ],
      }),
    )
    const block = opened.blocks.find((b) => b.type === 'image')!
    expect(block.imageRId).toBe('rId10')
    const saved = await saveDocx(opened, [
      {
        kind: 'xml',
        xml: onPicture(block.originalXml!, block.imageRId, (xml) =>
          patchImageParagraphXml(xml, { widthPx: 80, heightPx: 80 }),
        ),
        replaceImage: { base64: NEW_PNG, mime: 'image/png', rId: block.imageRId },
      },
    ])
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    const [photoXml, stampXml] = xml.split('id="p2"')
    // the photo and its fallback are as they were
    expect(photoXml).toContain('<a:blip r:embed="rId12"/>')
    expect(photoXml).toContain('<wp:extent cx="762000" cy="508000"/>')
    expect(photoXml).toContain('r:id="rId10"')
    expect(photoXml).toContain('width:60pt;height:40pt')
    // the stamp has the new picture and size
    expect(stampXml).toContain('width:60pt;height:60pt')
    expect(stampXml).not.toContain('rId10')
  })

  it('a VML stamp after a DrawingML logo with the same image is the one replaced and resized', async () => {
    const logo = `<w:r>${drawing()}</w:r>`
    const stamp = `<w:r>${vmlPict()}</w:r>`
    const opened = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p>${logo}${stamp}</w:p>`,
        withImage: true,
        docRootExtraAttrs: NS,
      }),
    )
    const block = opened.blocks.find((b) => b.type === 'image')!
    expect(block.imageRId).toBe('rId10')
    const saved = await saveDocx(opened, [
      {
        kind: 'xml',
        xml: onPicture(block.originalXml!, block.imageRId, (xml) =>
          patchImageParagraphXml(xml, { widthPx: 80, heightPx: 80 }),
        ),
        replaceImage: { base64: NEW_PNG, mime: 'image/png', rId: block.imageRId },
      },
    ])
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    const [logoXml, stampXml] = xml.split('<w:pict>')
    expect(logoXml).toContain('<a:blip r:embed="rId10"/>')
    expect(logoXml).toContain('<wp:extent cx="762000" cy="508000"/>')
    expect(stampXml).toContain('width:60pt;height:60pt')
    expect(stampXml).not.toContain('rId10')
  })

  it('a VML stamp after a hidden drawing holding the same image is the one edited', async () => {
    // a hidden DrawingML text box whose content holds a VML logo with the stamp's image
    const hidden =
      '<w:r><w:drawing><wp:anchor><wp:extent cx="762000" cy="508000"/><wp:docPr id="7" name="Box" hidden="1"/>' +
      '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
      `<wps:wsp><wps:txbx><w:txbxContent><w:p><w:r>${vmlPict().replace('p1', 'logo')}</w:r></w:p></w:txbxContent></wps:txbx></wps:wsp>` +
      '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>'
    const stamp = `<w:r>${vmlPict().replace('p1', 'stamp')}</w:r>`
    const opened = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p>${hidden}${stamp}</w:p>`,
        withImage: true,
        docRootExtraAttrs: NS,
      }),
    )
    const block = opened.blocks.find((b) => b.type === 'image')!
    expect(block.imageRId).toBe('rId10')
    const seen: string[] = []
    onPicture(block.originalXml!, block.imageRId, (xml) => (seen.push(xml), xml))
    expect(seen).toHaveLength(1)
    expect(seen[0]).toContain('id="stamp"')
    expect(seen[0]).not.toContain('id="logo"')
  })

  it('a DrawingML photo after a hidden one is the one cropped, the hidden one stays', async () => {
    const hidden = `<w:r>${drawing().replace('name="Picture 1"', 'name="Hidden" hidden="1"')}</w:r>`
    const photo = `<w:r>${drawing().replace('id="1" name="Picture 1"', 'id="2" name="Photo"')}</w:r>`
    const opened = await parseDocx(
      await buildDocx({ bodyXml: `<w:p>${hidden}${photo}</w:p>`, withImage: true }),
    )
    const block = opened.blocks.find((b) => b.type === 'image')!
    expect(block.imageRId).toBeUndefined()
    const seen: string[] = []
    const patched = onPicture(block.originalXml!, block.imageRId, (xml) => {
      seen.push(xml)
      return xml.replace('<a:srcRect t="16667" l="25000"/>', '')
    })
    expect(seen).toEqual([photo.slice(0, -'</w:r>'.length)])
    expect(patched).toBe(block.originalXml!.replace(photo, photo.replace(/<a:srcRect[^>]*>/, '')))
  })

  it('without an id, the picture edited is the first picture the reader draws, past rules, fallbacks and hidden drawings', () => {
    const hidden = `<w:r>${drawing().replace('name="Picture 1"', 'name="Hidden" hidden="1"')}</w:r>`
    const fallback = withFallback('<w:t>box</w:t>', drawing())
    const rule = '<w:r><w:pict><v:rect o:hr="t" style="width:0;height:1.5pt"/></w:pict></w:r>'
    const photo = `<w:r>${drawing().replace('id="1" name="Picture 1"', 'id="2" name="Photo"')}</w:r>`
    for (const [name, lead] of [
      ['hidden drawing, rule', hidden + rule],
      ['fallback, rule', fallback + rule],
      ['fallback', fallback],
    ]) {
      const paragraph = `<w:p>${lead}${photo}</w:p>`
      const seen: string[] = []
      onPicture(paragraph, undefined, (xml) => (seen.push(xml), xml))
      expect(seen, name).toEqual([photo.slice(0, -'</w:r>'.length)])
    }
  })

  it('a DrawingML photo after a hidden one is the one replaced', async () => {
    const hidden = drawing().replace('name="Picture 1"/>', 'name="Picture 1" hidden="1"/>')
    const visible = drawing().replace('id="1" name="Picture 1"', 'id="2" name="Picture 2"')
    const opened = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p><w:r>${hidden}</w:r><w:r>${visible}</w:r></w:p>`,
        withImage: true,
        docRootExtraAttrs: NS,
      }),
    )
    const block = opened.blocks.find((b) => b.type === 'image')!
    expect(block.imageRId).toBeUndefined()
    const saved = await saveDocx(opened, [
      {
        kind: 'xml',
        xml: block.originalXml!,
        replaceImage: { base64: NEW_PNG, mime: 'image/png' },
      },
    ])
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    const blips = [...xml.matchAll(/<wp:docPr id="(\d)"[\s\S]*?<a:blip r:embed="([^"]+)"/g)]
    expect(blips.map((m) => [m[1], m[2] === 'rId10'])).toEqual([
      ['1', true],
      ['2', false],
    ])
  })

  it('a picture whose run holds a text box with runs of its own is edited in that run', () => {
    const textBox =
      '<w:pict><v:shape id="tb" style="width:100pt;height:50pt"><v:textbox><w:txbxContent>' +
      '<w:p><w:r><w:t>Caption</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict>'
    const stamp = vmlPict('<v:imagedata r:id="rId10" o:title=""/>')
    for (const order of ['text box first', 'picture first']) {
      const kids = order === 'text box first' ? textBox + stamp : stamp + textBox
      const paragraph = `<w:p><w:r><w:rPr><w:b/></w:rPr>${kids}</w:r><w:r><w:t>after</w:t></w:r></w:p>`
      const seen: string[] = []
      const patched = onPicture(paragraph, 'rId10', (xml) => {
        seen.push(xml)
        return patchImageParagraphXml(xml, { widthPx: 80, heightPx: 80 })
      })
      expect(seen, order).toEqual([stamp])
      expect(patched, order).toBe(
        paragraph.replace('width:60pt;height:40pt', 'width:60pt;height:60pt'),
      )
    }
  })

  it("a resized picture's VML fallback takes the new size", async () => {
    const r = await replacedPicture(withFallback(drawing(), vmlPict()), (xml) =>
      patchImageParagraphXml(xml, { widthPx: 80, heightPx: 80 }),
    )
    expect(r.xml).toContain('<wp:extent cx="762000" cy="762000"/>')
    expect(r.xml).toContain('style="width:60pt;height:60pt"')
  })

  it('a VML-only picture in a v:rect opens at its box and is resized there', async () => {
    const rect = vmlPict().replace(/v:shape\b/g, 'v:rect')
    const opened = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p><w:r>${rect}</w:r></w:p>`,
        withImage: true,
        docRootExtraAttrs: NS,
      }),
    )
    const block = opened.blocks.find((b) => b.type === 'image')!
    expect([block.imageWidthPx, block.imageHeightPx]).toEqual([80, 53])
    const r = await replacedPicture(`<w:r>${rect}</w:r>`, (xml) =>
      patchImageParagraphXml(xml, { widthPx: 80, heightPx: 80 }),
    )
    expect(r.xml).toContain('<v:rect id="p1" type="#_x0000_t75" style="width:60pt;height:60pt">')
  })

  it('a resized VML-only picture reopens at its new size', async () => {
    const r = await replacedPicture(`<w:r>${vmlPict()}</w:r>`, (xml) =>
      patchImageParagraphXml(xml, { widthPx: 80, heightPx: 80 }),
    )
    const block = (await parseDocx(r.saved)).blocks.find((b) => b.type === 'image')!
    expect([block.imageWidthPx, block.imageHeightPx]).toEqual([80, 80])
  })
})
