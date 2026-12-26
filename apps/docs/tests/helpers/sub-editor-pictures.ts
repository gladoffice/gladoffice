// SPDX-License-Identifier: Apache-2.0
// A document with a picture in its header (a picture-only line) and one in a text box: the run
// pictures that the text box and header editors edit (docs-picture-tab-ui.md).
import { buildDocx } from '../../../../packages/docx-engine/tests/helpers/build-docx'

export const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'

/** a 100 x 50 px inline picture named `name`, its bytes at `rId` */
export const pictureRun = (name: string, rId: string) =>
  '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
  `<wp:extent cx="952500" cy="476250"/><wp:docPr id="7" name="${name}"/>` +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  `<pic:pic><pic:nvPicPr><pic:cNvPr id="7" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
  `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="476250"/></a:xfrm>' +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
  '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'

/** the same picture square-wrapped at the start of its paragraph's column */
const floatingRun = (name: string, rId: string) =>
  pictureRun(name, rId)
    .replace(
      /<wp:inline [^>]*>/,
      '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251660288" ' +
        'behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>' +
        '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
        '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>',
    )
    .replace('<wp:docPr', '<wp:wrapSquare wrapText="bothSides"/><wp:docPr')
    .replace('</wp:inline>', '</wp:anchor>')

const TEXTBOX = (picture: typeof pictureRun) =>
  '<w:p><w:r><w:drawing>' +
  '<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251659264" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
  '<wp:simplePos x="0" y="0"/>' +
  '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
  '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
  '<wp:extent cx="3000000" cy="1500000"/><wp:wrapTopAndBottom/><wp:docPr id="9" name="Box"/>' +
  '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
  '<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
  '<wps:cNvSpPr txBox="1"/>' +
  '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3000000" cy="1500000"/></a:xfrm>' +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
  '<a:ln w="9525"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></wps:spPr>' +
  '<wps:txbx><w:txbxContent><w:p><w:r><w:t xml:space="preserve">In the box </w:t></w:r>' +
  `${picture('Boxed', 'rId10')}</w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>` +
  '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>'

const STRIP = (root: 'hdr' | 'ftr', picture: string, text: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${root} ${NS}>` +
  `<w:p>${picture}</w:p><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:${root}>`

export const PICTURE_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>' +
  '</Relationships>'

export const pictureField =
  '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> INCLUDEPICTURE "logo.png" </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  pictureRun('Logo', 'rId10') +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'

export function pictureFieldDocx() {
  const rel =
    '<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>'
  return buildDocx({
    withImage: true,
    bodyXml: pictureField,
    headerXml: pictureField + '<w:p><w:r><w:t>Acme</w:t></w:r></w:p>',
    footerXml: pictureField,
    headerRelsXml: rel,
    footerRelsXml: rel,
  })
}

const strip = (root: 'hdr' | 'ftr', name: string, xml: string) => [
  {
    path: `word/${name}.xml`,
    xml,
    contentType: `application/vnd.openxmlformats-officedocument.wordprocessingml.${root === 'hdr' ? 'header' : 'footer'}+xml`,
  },
  {
    path: `word/_rels/${name}.xml.rels`,
    xml: PICTURE_RELS,
    contentType: 'application/vnd.openxmlformats-package.relationships+xml',
  },
]

/** `floating`: the text box's picture square-wrapped instead of in line with text; `strips`:
 *  the header's too, and a footer with a square-wrapped picture */
export const subEditorPicturesDocx = (floating = false, strips = floating) => {
  const picture = floating ? floatingRun : pictureRun
  return buildDocx({
    bodyXml: `<w:p><w:r><w:t>Body text</w:t></w:r></w:p>${TEXTBOX(picture)}<w:p><w:r><w:t>After</w:t></w:r></w:p>`,
    withImage: true,
    sectPrExtra:
      '<w:headerReference w:type="default" r:id="rId20"/>' +
      (strips ? '<w:footerReference w:type="default" r:id="rId21"/>' : ''),
    extraRels:
      '<Relationship Id="rId20" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' +
      (strips
        ? '<Relationship Id="rId21" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>'
        : ''),
    extraParts: [
      ...strip(
        'hdr',
        'header1',
        STRIP('hdr', (strips ? floatingRun : pictureRun)('Logo', 'rId1'), 'Letterhead'),
      ),
      ...(strips
        ? strip('ftr', 'footer1', STRIP('ftr', picture('Seal', 'rId1'), 'Footer line'))
        : []),
    ],
  })
}
