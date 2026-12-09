// SPDX-License-Identifier: Apache-2.0
// The picture the editor opened is the one the save plan resizes and replaces
// (docs/spec/docs-picture-dialogs-ui.md).
import { expect, it } from 'vitest'
import JSZip from 'jszip'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { buildDocx, TINY_PNG_BASE64 } from '../../docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'

const NS =
  'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"'
const photo =
  '<w:r><w:drawing><wp:inline><wp:extent cx="762000" cy="508000"/><wp:docPr id="1" name="Photo"/>' +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  '<pic:pic><pic:blipFill><a:blip r:embed="rId12"/></pic:blipFill></pic:pic></a:graphicData>' +
  '</a:graphic></wp:inline></w:drawing></w:r>'
const stamp =
  '<w:r><w:pict><v:shape id="p1" type="#_x0000_t75" style="width:60pt;height:40pt">' +
  '<v:imagedata r:id="rId10" o:title=""/></v:shape></w:pict></w:r>'

it('a resized and replaced VML picture goes through the save plan to the run opened', async () => {
  for (const runs of [photo + stamp, stamp + photo]) {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p>${runs}</w:p>`,
        withImage: true,
        docRootExtraAttrs: NS,
        extraRels:
          '<Relationship Id="rId12" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/photo.png"/>',
        binaryParts: [
          {
            path: 'word/media/photo.png',
            base64: TINY_PNG_BASE64,
            extension: 'png',
            contentType: 'image/png',
          },
        ],
      }),
    )
    const json = blocksToPmDoc(parsed.blocks) as { content: PmNode[] }
    const picture = json.content.find((n) => n.attrs?.blockType === 'image')!
    expect(parsed.blocks.find((b) => b.type === 'image')!.imageRId).toBe('rId10')
    Object.assign(picture.attrs!, {
      imageWidthPx: 80,
      imageHeightPx: 80,
      imageReplace: { base64: TINY_PNG_BASE64, mime: 'image/png' },
    })
    const plan = pmDocToSavePlan(json as PmNode, parsed.blocks, parsed.extras.elements)
    const zip = await JSZip.loadAsync(await saveDocx(parsed, plan.saveBlocks, {}))
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml, runs).toContain('<a:blip r:embed="rId12"/>')
    expect(xml, runs).toContain('<wp:extent cx="762000" cy="508000"/>')
    expect(xml, runs).toContain('style="width:60pt;height:60pt"')
    expect(xml, runs).not.toMatch(/["']rId10["']/)
  }
})
