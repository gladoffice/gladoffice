// SPDX-License-Identifier: Apache-2.0
// A .docx whose colour attributes carry markup and CSS instead of hex digits, one per
// parser that reads a colour (docs/spec/docs-document-runtime.md). Shared by the
// engine test and the docs-core renderer tests.
import { buildLineParagraphXml, buildShapeParagraphXml } from '../../src/generate'
import { watermarkParagraphXml } from '../../src/watermark'
import { buildDocx } from './build-docx'

/** starts with six hex digits, so a prefix match alone would still pass it through */
export const HOSTILE_COLOUR =
  '00FF00"/><script>evil()</script>;background:url(https://evil.example/c.png)'
/** the watermark colour from the bug report: markup only */
export const HOSTILE_WATERMARK_COLOUR = '"/><script>evil()</script>'
/** every hostile value contains this marker */
export const HOSTILE_MARKER = 'evil'

const xmlAttr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const P = xmlAttr(HOSTILE_COLOUR)

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const NS =
  `${W_NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
  'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" ' +
  'xmlns:w10="urn:schemas-microsoft-com:office:word"'

const SHD = `<w:shd w:val="clear" w:color="auto" w:fill="${P}"/>`
const BORDER = (tag: string) => `<w:${tag} w:val="single" w:sz="4" w:space="1" w:color="${P}"/>`

/** run colour, shading and border; paragraph shading, borders and tracked old shading */
const PARAGRAPH =
  '<w:p><w:pPr>' +
  `<w:pBdr>${BORDER('top')}</w:pBdr>${SHD}` +
  `<w:pPrChange w:id="9" w:author="A"><w:pPr>${SHD}</w:pPr></w:pPrChange>` +
  '</w:pPr>' +
  `<w:r><w:rPr><w:bdr w:val="single" w:sz="4" w:color="${P}"/>${SHD}<w:color w:val="${P}"/></w:rPr>` +
  '<w:t>run</w:t></w:r>' +
  '<w:r><w:rPr><w:rStyle w:val="EvilChar"/></w:rPr><w:t>styled</w:t></w:r></w:p>'

/** table borders and fill, cell borders and fill, table-style fill */
const TABLE =
  '<w:tbl><w:tblPr><w:tblStyle w:val="EvilTable"/>' +
  `<w:tblBorders>${BORDER('top')}${BORDER('insideH')}</w:tblBorders>${SHD}</w:tblPr>` +
  '<w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:tcPr>' +
  `<w:tcBorders>${BORDER('top')}</w:tcBorders>${SHD}</w:tcPr>` +
  '<w:p><w:r><w:t>cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'

const STYLES =
  '<w:style w:type="character" w:styleId="EvilChar"><w:name w:val="Evil Char"/>' +
  `<w:rPr><w:color w:val="${P}"/><w:bdr w:val="single" w:sz="4" w:color="${P}"/>${SHD}</w:rPr></w:style>` +
  '<w:style w:type="table" w:styleId="EvilTable"><w:name w:val="Evil Table"/>' +
  `<w:tcPr>${SHD}</w:tcPr></w:style>`

/** VML horizontal rule (fillcolor) */
const RULE =
  '<w:p><w:r><w:pict><v:rect style="width:0;height:1.5pt" o:hralign="center" o:hrstd="t" ' +
  `o:hr="t" fillcolor="${P}" stroked="f"/></w:pict></w:r></w:p>`

/** SmartArt drawing part: an srgbClr fill and text colour, and a scheme name that is no slot */
const DIAGRAM_P =
  '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="2857500" cy="952500"/><wp:docPr id="40" name="Diagram 1"/>' +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram">' +
  '<dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" ' +
  'r:dm="rId40" r:lo="rId41" r:qs="rId42" r:cs="rId43"/>' +
  '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'

const DIAGRAM_DATA_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><dgm:ptLst>' +
  '<dgm:pt modelId="{1}"><dgm:t><a:bodyPr/><a:p><a:r><a:t>Node</a:t></a:r></a:p></dgm:t></dgm:pt>' +
  '</dgm:ptLst></dgm:dataModel>'

const dspShape = (x: number, fill: string, text: string) =>
  `<dsp:sp modelId="{${x}}"><dsp:nvSpPr><dsp:cNvPr id="${x}" name=""/><dsp:cNvSpPr/></dsp:nvSpPr>` +
  `<dsp:spPr><a:xfrm><a:off x="${x * 1000000}" y="0"/><a:ext cx="952500" cy="476250"/></a:xfrm>` +
  `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}</dsp:spPr>` +
  `<dsp:txBody><a:bodyPr/><a:p><a:r><a:rPr sz="1200"><a:solidFill><a:srgbClr val="${P}"/></a:solidFill></a:rPr>` +
  `<a:t>${text}</a:t></a:r></a:p></dsp:txBody></dsp:sp>`

const DIAGRAM_DRAWING_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<dsp:drawing xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><dsp:spTree>' +
  '<dsp:nvGrpSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvGrpSpPr/></dsp:nvGrpSpPr><dsp:grpSpPr/>' +
  dspShape(1, `<a:solidFill><a:srgbClr val="${P}"/></a:solidFill>`, 'Srgb') +
  dspShape(2, '<a:solidFill><a:schemeClr val="toString"/></a:solidFill>', 'Scheme') +
  '</dsp:spTree></dsp:drawing>'

/** header: the WordArt watermark and a table cell fill */
const HEADER_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  `<w:hdr ${NS}>` +
  watermarkParagraphXml({ text: 'DRAFT', colorHex: HOSTILE_WATERMARK_COLOUR }) +
  '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc>' +
  `<w:tcPr>${SHD}</w:tcPr><w:p><w:r><w:t>head</w:t></w:r></w:p></w:tc></w:tr></w:tbl>` +
  '<w:p/></w:hdr>'

const PAGE_BORDERS = `<w:pgBorders w:offsetFrom="page">${BORDER('top')}</w:pgBorders>`

export async function buildHostileColourDocx(): Promise<Uint8Array> {
  return buildDocx({
    bodyXml:
      PARAGRAPH +
      TABLE +
      '<w:p/>' +
      buildLineParagraphXml({ kind: 'line', id: 21, colorHex: P }) +
      buildShapeParagraphXml({ prst: 'rect', id: 22, fillHex: P, borderHex: P }) +
      RULE +
      DIAGRAM_P,
    extraStylesXml: STYLES,
    extraRels:
      '<Relationship Id="rId40" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData" Target="diagrams/data1.xml"/>' +
      '<Relationship Id="rId44" Type="http://schemas.microsoft.com/office/2007/relationships/diagramDrawing" Target="diagrams/drawing1.xml"/>' +
      '<Relationship Id="rId50" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>',
    extraParts: [
      {
        path: 'word/diagrams/data1.xml',
        xml: DIAGRAM_DATA_XML,
        contentType: 'application/vnd.openxmlformats-officedocument.drawingml.diagramData+xml',
      },
      {
        path: 'word/diagrams/drawing1.xml',
        xml: DIAGRAM_DRAWING_XML,
        contentType: 'application/vnd.ms-office.drawingml.diagramDrawing+xml',
      },
      {
        path: 'word/header1.xml',
        xml: HEADER_XML,
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
      },
    ],
    sectPrExtra: `<w:headerReference w:type="default" r:id="rId50"/>${PAGE_BORDERS}`,
  })
}

/** Paths of string values (Map entries and arrays included) that contain `needle`. */
export function pathsContaining(value: unknown, needle: string, path = '$'): string[] {
  if (typeof value === 'string') return value.includes(needle) ? [path] : []
  if (value === null || typeof value !== 'object') return []
  const entries: [string, unknown][] =
    value instanceof Map
      ? [...value.entries()].map(([k, v]) => [String(k), v])
      : Object.entries(value as Record<string, unknown>)
  return entries.flatMap(([k, v]) => pathsContaining(v, needle, `${path}.${k}`))
}
