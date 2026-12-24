// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { LINKED_PICTURE_PLACEHOLDER, parseDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const LINKED_IMAGE_URL = 'https://example.com/cfimages?u1=abc&width=2560'

const LINKED_IMAGE_PARAGRAPH =
  '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/>' +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  '<pic:pic><pic:blipFill><a:blip r:link="rId30"/></pic:blipFill></pic:pic>' +
  '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'

const IMAGE_REL = `<Relationship Id="rId30" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${LINKED_IMAGE_URL.replace(/&/g, '&amp;')}" TargetMode="External"/>`

/** INCLUDEPICTURE field whose cached result is the linked drawing (as produced by some converters) */
const INCLUDEPICTURE_PARAGRAPH =
  '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  `<w:r><w:instrText xml:space="preserve"> INCLUDEPICTURE \\d "${LINKED_IMAGE_URL.replace(/&/g, '&amp;')}" \\y </w:instrText></w:r>` +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/>' +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  '<pic:pic><pic:blipFill><a:blip r:link="rId30"/></pic:blipFill></pic:pic>' +
  '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'

describe('linked (external) pictures', () => {
  it('a linked picture parses as the placeholder, never its address', async () => {
    // Word downloads linked pictures on open; GladOffice requests nothing from another site
    // (docs/spec/editors.md, Docs › Linked pictures)
    const bytes = await buildDocx({ bodyXml: LINKED_IMAGE_PARAGRAPH, extraRels: IMAGE_REL })
    const doc = await parseDocx(bytes)
    const block = doc.blocks[0]
    expect(block.type).toBe('image')
    expect(block.imageDataUrl).toBe(LINKED_PICTURE_PLACEHOLDER)
    // imageLink names the linked file for its owner; nothing draws or requests it
    const { imageLink, ...drawn } = block
    expect(imageLink).toBe(LINKED_IMAGE_URL)
    expect(JSON.stringify(drawn)).not.toContain('example.com/cfimages')
    expect(block.originalXml).toContain('r:link="rId30"')
  })

  it('every way a picture can name an external target parses as the placeholder', async () => {
    const pic = (blip: string) => LINKED_IMAGE_PARAGRAPH.replace('<a:blip r:link="rId30"/>', blip)
    const vml =
      '<w:p><w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="width:50pt;height:50pt">' +
      '<v:imagedata r:id="rId30"/></v:shape></w:pict></w:r></w:p>'
    const table = (inner: string) =>
      '<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>' +
      `${inner}</w:tc></w:tr></w:tbl>`
    const bodyXml = [
      pic('<a:blip r:embed="rId30"/>'),
      table(pic('<a:blip r:link="rId30"/>')),
      table(vml),
      vml,
    ].join('')
    const doc = await parseDocx(await buildDocx({ bodyXml, extraRels: IMAGE_REL }))
    const drawn = doc.blocks.map(({ imageLink: _, ...block }) => block)
    expect(JSON.stringify(drawn)).not.toContain('example.com/cfimages')
    expect(doc.blocks[0].imageDataUrl).toBe(LINKED_PICTURE_PLACEHOLDER)
  })

  it('shows the picture for INCLUDEPICTURE field paragraphs instead of a field chip', async () => {
    const bytes = await buildDocx({ bodyXml: INCLUDEPICTURE_PARAGRAPH, extraRels: IMAGE_REL })
    const doc = await parseDocx(bytes)
    const block = doc.blocks[0]
    expect(block.type).toBe('image')
    expect(block.imageDataUrl).toBe(LINKED_PICTURE_PLACEHOLDER)
    // still protected: saving must keep the original field XML byte-identical
    expect(block.originalXml).toContain('INCLUDEPICTURE')
  })

  it('keeps the text visible when INCLUDEPICTURE shares the paragraph with text', async () => {
    const bodyXml = INCLUDEPICTURE_PARAGRAPH.replace(
      '<w:p>',
      '<w:p><w:r><w:t>Company logo: </w:t></w:r>',
    )
    const doc = await parseDocx(await buildDocx({ bodyXml, extraRels: IMAGE_REL }))
    const block = doc.blocks[0]
    // the field passthrough keeps the text instead of an image block dropping it
    expect(block.type).toBe('passthrough')
    expect(block.previewText).toContain('Company logo:')
    expect(block.originalXml).toContain('INCLUDEPICTURE')
  })
})

describe('linked pictures notice', () => {
  it('the parse says whether any part links a picture', async () => {
    const linked = await parseDocx(
      await buildDocx({ bodyXml: LINKED_IMAGE_PARAGRAPH, extraRels: IMAGE_REL }),
    )
    expect(linked.extras.linkedPictures).toBe(true)
    const hyperlinkOnly = await parseDocx(
      await buildDocx({
        bodyXml: '<w:p><w:r><w:t>x</w:t></w:r></w:p>',
        extraRels:
          '<Relationship Id="rId31" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/" TargetMode="External"/>',
      }),
    )
    expect(hyperlinkOnly.extras.linkedPictures).toBeUndefined()
  })
})
