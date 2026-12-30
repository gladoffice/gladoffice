// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

const fixture = resolve(
  import.meta.dirname,
  '../../../pptx-engine/tests/fixtures/01_standard_business.pptx',
)
export const business = () => new Uint8Array(readFileSync(fixture))

/** the fixture with a logo its master draws (100 px wide, at 60 px), and a second master whose
 * layout slide 2 is on; `more` edits its parts at the end */
export function twoMasters(more: Record<string, (xml: string) => string> = {}) {
  const zip = unzipSync(business())
  const edit = (path: string, change: (xml: string) => string, to = path) =>
    (zip[to] = strToU8(change(strFromU8(zip[path]!))))
  const logo =
    '<p:sp><p:nvSpPr><p:cNvPr id="97" name="Logo"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="381000" y="381000"/><a:ext cx="635000" cy="635000"/></a:xfrm>' +
    '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp>'
  edit('ppt/slideMasters/slideMaster1.xml', (xml) =>
    xml.replace('</p:spTree>', `${logo}</p:spTree>`),
  )
  const second = (text: string) =>
    text
      .replace(/slideMaster1\.xml/g, 'slideMaster2.xml')
      .replace(/slideLayout(\d+)\.xml/g, 'slideLayout2$1.xml')
      .replace(/(<p:sldLayoutId id="21474)8/g, '$19')
  for (const path of Object.keys(zip))
    if (/^ppt\/slide(Masters|Layouts)\//.test(path)) edit(path, second, second(path))
  edit('ppt/slides/_rels/slide2.xml.rels', second)
  edit('ppt/presentation.xml', (xml) =>
    xml.replace(
      '</p:sldMasterIdLst>',
      '<p:sldMasterId id="2147493000" r:id="rId99"/></p:sldMasterIdLst>',
    ),
  )
  edit('ppt/_rels/presentation.xml.rels', (xml) =>
    xml.replace(
      '</Relationships>',
      '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster2.xml"/></Relationships>',
    ),
  )
  edit('[Content_Types].xml', (xml) =>
    xml.replace(/<Override [^>]*slide(?:Master|Layout)\d+\.xml"[^>]*>/g, (m) => m + second(m)),
  )
  for (const [path, change] of Object.entries(more)) edit(path, change)
  return zipSync(zip)
}
