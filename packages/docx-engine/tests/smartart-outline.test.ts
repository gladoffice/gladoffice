// SPDX-License-Identifier: Apache-2.0
// A Word SmartArt whose layout is ours brings its outline beside its drawing, and a save
// writes it back as SmartArt (docs/spec/smartart.md, Word files).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import type { Diagram } from '@gladoffice/diagram-core'
import {
  dataModelXml,
  definitionParts,
  drawingPartXml,
  relIdsXml,
  SMARTART_PARTS,
} from '@gladoffice/diagram-core/ooxml'
import { parseDocx, saveDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'
import { lazyMediaUrl } from '../src/lazy-media'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'

const DIAGRAM: Diagram = {
  layout: 'org-chart',
  nodes: [
    { id: 'a', text: 'Board', level: 0 },
    { id: 'b', text: 'Finance ', level: 1 },
    { id: 'c', text: 'Product\nDesign', level: 1 },
  ],
}

const SHAPE =
  '<dsp:sp modelId="{00000001-0000-4000-8000-000000100000}"><dsp:nvSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvSpPr/></dsp:nvSpPr>' +
  '<dsp:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="476250"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
  '<a:solidFill><a:srgbClr val="4472C4"/></a:solidFill></dsp:spPr>' +
  '<dsp:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Board</a:t></a:r></a:p></dsp:txBody></dsp:sp>'

const PARAGRAPH =
  '<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
  '<wp:extent cx="4572000" cy="2743200"/><wp:docPr id="1" name="Diagram 1"/>' +
  `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${relIdsXml({ dm: 'rId40', lo: 'rId41', qs: 'rId42', cs: 'rId43' })}</a:graphic>` +
  '</wp:inline></w:drawing></w:r></w:p>'

// node ids are the reader's own, in outline order
const DIAGRAM_BACK: Diagram = {
  layout: DIAGRAM.layout,
  nodes: DIAGRAM.nodes.map((n, i) => ({ ...n, id: `n${i + 1}` })),
}

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

async function smartArtDocx(
  diagram: Diagram,
  pictures?: Map<string, string>,
  paragraph = PARAGRAPH,
) {
  const defs = definitionParts(diagram)
  const parts = {
    data: dataModelXml(diagram, 1, 'rId44', pictures),
    layout: defs.layout,
    quickStyle: defs.quickStyle,
    colors: defs.colors,
    drawing: drawingPartXml([SHAPE]),
  }
  const names = ['data', 'layout', 'quickStyle', 'colors', 'drawing'] as const
  return buildDocx({
    bodyXml: paragraph,
    extraRels: names
      .map(
        (part, i) =>
          `<Relationship Id="rId${40 + i}" Type="${SMARTART_PARTS[part].rel}" Target="diagrams/${part}1.xml"/>`,
      )
      .join(''),
    extraParts: names.map((part) => ({
      path: `word/diagrams/${part}1.xml`,
      xml: parts[part],
      contentType: SMARTART_PARTS[part].type,
    })),
  })
}

describe('SmartArt outline in Word files', () => {
  it('a Word SmartArt whose layout is ours imports its outline beside its drawing', async () => {
    const doc = await parseDocx(await smartArtDocx(DIAGRAM))
    const display = doc.blocks[0]!.diagramDisplay!
    expect(display.shapes.length).toBeGreaterThan(0)
    expect(display.diagram?.layout).toBe('org-chart')
    expect(display.diagram?.nodes.map((n) => [n.text, n.level])).toEqual([
      ['Board', 0],
      ['Finance ', 1],
      ['Product\nDesign', 1],
    ])
  })

  it('a Word SmartArt saves back as SmartArt with the same outline', async () => {
    const parsed = await parseDocx(await smartArtDocx(DIAGRAM))
    const block = parsed.blocks[0]!
    const saved = await saveDocx(parsed, [{ kind: 'original', docxIndex: block.docxIndex! }])
    const zip = await JSZip.loadAsync(saved)
    for (const part of ['data', 'layout', 'quickStyle', 'colors', 'drawing'])
      expect(zip.file(`word/diagrams/${part}1.xml`)).not.toBeNull()
    if (xmllintAvailable()) expect(await validateOoxml(saved)).toEqual([])
    const again = await parseDocx(saved)
    expect(again.blocks[0]!.diagramDisplay?.diagram).toEqual(block.diagramDisplay?.diagram)
  })

  it('a node picture comes back into the outline through the data part rels', async () => {
    const zip = await JSZip.loadAsync(await smartArtDocx(DIAGRAM, new Map([['b', 'rId1']])))
    zip.file(
      'word/diagrams/_rels/data1.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>',
    )
    zip.file(
      'word/media/image1.png',
      Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0)),
    )
    const doc = await parseDocx(await zip.generateAsync({ type: 'uint8array' }))
    const nodes = doc.blocks[0]!.diagramDisplay!.diagram!.nodes
    expect(nodes[1]!.picture).toBe(`data:image/png;base64,${PNG}`)
    expect(nodes[0]!.picture).toBeUndefined()
  })

  it('a node picture our save cannot write again leaves the diagram as a drawing only', async () => {
    const zip = await JSZip.loadAsync(await smartArtDocx(DIAGRAM, new Map([['b', 'rId1']])))
    zip.file(
      'word/diagrams/_rels/data1.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.bmp"/></Relationships>',
    )
    zip.file('word/media/image1.bmp', Uint8Array.from([0x42, 0x4d, 0, 0, 0, 0]))
    const ct = await zip.file('[Content_Types].xml')!.async('string')
    zip.file(
      '[Content_Types].xml',
      ct.replace('</Types>', '<Default Extension="bmp" ContentType="image/bmp"/></Types>'),
    )
    const display = (await parseDocx(await zip.generateAsync({ type: 'uint8array' }))).blocks[0]!
      .diagramDisplay!
    expect(display.shapes.length).toBeGreaterThan(0)
    expect(display.diagram).toBeUndefined()
  })

  it('a node picture served from the source file saves as its own media part', async () => {
    const zip = await JSZip.loadAsync(await buildDocx({ bodyXml: '<w:p/>' }))
    zip.file(
      'word/media/photo.png',
      Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0)),
    )
    const parsed = await parseDocx(await zip.generateAsync({ type: 'uint8array' }))
    const picture = lazyMediaUrl('a'.repeat(64), 'word/media/photo.png')
    const diagram: Diagram = {
      ...DIAGRAM,
      nodes: DIAGRAM.nodes.map((n, i) => (i === 1 ? { ...n, picture } : n)),
    }
    const saved = await saveDocx(parsed, [
      { kind: 'diagram', diagram, extentPx: { w: 600, h: 300 } },
    ])
    const rels = await (
      await JSZip.loadAsync(saved)
    )
      .file('word/diagrams/_rels/data1.xml.rels')
      ?.async('string')
    expect(rels).toContain('Target="../media/photo.png"')
  })

  it('a new diagram saves as SmartArt drawn by our layout', async () => {
    const parsed = await parseDocx(
      await buildDocx({ bodyXml: '<w:p><w:r><w:t>Intro</w:t></w:r></w:p>' }),
    )
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: parsed.blocks[0]!.docxIndex! },
      { kind: 'diagram', diagram: DIAGRAM, extentPx: { w: 600, h: 300 } },
    ])
    if (xmllintAvailable()) expect(await validateOoxml(saved)).toEqual([])
    const again = await parseDocx(saved)
    const display = again.blocks[1]!.diagramDisplay!
    expect(display.diagram).toEqual(DIAGRAM_BACK)
    expect(display.widthPx).toBe(600)
    expect(display.shapes.some((s) => s.texts?.join('\n') === 'Product\nDesign')).toBe(true)
  })

  it('a new diagram’s node picture saves in its data and drawing parts and reads back', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: '<w:p/>' }))
    const picture = `data:image/png;base64,${PNG}`
    const diagram: Diagram = {
      ...DIAGRAM,
      nodes: DIAGRAM.nodes.map((n, i) => (i === 1 ? { ...n, picture } : n)),
    }
    const saved = await saveDocx(parsed, [
      { kind: 'diagram', diagram, extentPx: { w: 600, h: 300 } },
    ])
    if (xmllintAvailable()) expect(await validateOoxml(saved)).toEqual([])
    const display = (await parseDocx(saved)).blocks[0]!.diagramDisplay!
    expect(display.diagram!.nodes[1]!.picture).toBe(picture)
    expect(display.shapes.some((s) => s.imageDataUrl === picture)).toBe(true)
  })

  it('an edited Word diagram keeps its paragraph: text beside it, alignment, its drawing', async () => {
    const drawing = PARAGRAPH.slice('<w:p>'.length, -'</w:p>'.length)
    const paragraph =
      '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>Before</w:t></w:r>' +
      drawing +
      '<w:r><w:t>After</w:t></w:r></w:p>'
    const parsed = await parseDocx(await smartArtDocx(DIAGRAM, undefined, paragraph))
    const block = parsed.blocks.find((b) => b.diagramDisplay?.diagram)!
    const edited: Diagram = {
      ...block.diagramDisplay!.diagram!,
      nodes: [...block.diagramDisplay!.diagram!.nodes, { id: 'x', text: 'Sales', level: 1 }],
    }
    const saved = await saveDocx(parsed, [
      {
        kind: 'xml',
        xml: block.originalXml!,
        docxIndex: block.docxIndex!,
        replaceDiagram: { diagram: edited, extentPx: { w: 480, h: 288 } },
      },
    ])
    if (xmllintAvailable()) expect(await validateOoxml(saved)).toEqual([])
    const doc = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    expect(doc).toContain('<w:jc w:val="center"/>')
    expect(doc).toMatch(/Before<\/w:t>.*<wp:inline.*After<\/w:t>/s)
    expect(doc).not.toContain('r:dm="rId40"')
    const again = (await parseDocx(saved)).blocks.find((b) => b.diagramDisplay?.diagram)!
    expect(again.diagramDisplay!.diagram!.nodes.map((n) => n.text)).toContain('Sales')
  })

  it('an edited floating Word diagram keeps its anchor and its section break', async () => {
    const sectPr = '<w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/></w:sectPr>'
    const anchored = PARAGRAPH.replace(
      /<wp:inline[^>]*>/,
      '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
        '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>9525</wp:posOffset></wp:positionH>' +
        '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>',
    )
      .replace('<wp:docPr', '<wp:wrapSquare wrapText="bothSides"/><wp:docPr')
      .replace('</wp:inline>', '</wp:anchor>')
      // a section-break paragraph with no text of its own reads as a break chip, not a diagram
      .replace('<w:p>', `<w:p><w:pPr>${sectPr}</w:pPr><w:r><w:t>Last line</w:t></w:r>`)
    const parsed = await parseDocx(await smartArtDocx(DIAGRAM, undefined, anchored))
    const block = parsed.blocks.find((b) => b.diagramDisplay?.diagram)!
    const saved = await saveDocx(parsed, [
      {
        kind: 'xml',
        xml: block.originalXml!,
        docxIndex: block.docxIndex!,
        replaceDiagram: {
          diagram: block.diagramDisplay!.diagram!,
          extentPx: { w: 480, h: 288 },
        },
      },
    ])
    if (xmllintAvailable()) expect(await validateOoxml(saved)).toEqual([])
    const doc = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    expect(doc).toMatch(
      /<w:sectPr><w:pgSz[^>]*landscape"\/><\/w:sectPr>.*<wp:anchor.*<wp:wrapSquare/s,
    )
    expect(doc).not.toContain('r:dm="rId40"')
  })

  it('a diagram that shares its paragraph with another drawing keeps the drawing only', async () => {
    const drawing = PARAGRAPH.slice('<w:p>'.length, -'</w:p>'.length)
    const parsed = await parseDocx(
      await smartArtDocx(DIAGRAM, undefined, `<w:p>${drawing}${drawing}</w:p>`),
    )
    const display = parsed.blocks[0]!.diagramDisplay!
    expect(display.shapes.length).toBeGreaterThan(0)
    expect(display.diagram).toBeUndefined()
  })

  it('an untouched Word SmartArt stays byte for byte beside an edit', async () => {
    const bytes = await smartArtDocx(DIAGRAM, undefined, `${PARAGRAPH}<w:p/>`)
    const parsed = await parseDocx(bytes)
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: parsed.blocks[0]!.docxIndex! },
      { kind: 'diagram', diagram: DIAGRAM, extentPx: { w: 600, h: 300 } },
    ])
    const [before, after] = [await JSZip.loadAsync(bytes), await JSZip.loadAsync(saved)]
    for (const part of ['data', 'layout', 'quickStyle', 'colors', 'drawing']) {
      const path = `word/diagrams/${part}1.xml`
      expect(await after.file(path)!.async('string')).toBe(await before.file(path)!.async('string'))
      expect(after.file(`word/diagrams/${part}2.xml`)).not.toBeNull()
    }
    const doc = await after.file('word/document.xml')!.async('string')
    expect(doc).toContain('r:dm="rId40"')
  })

  it('a layout that is not ours keeps the drawing only', async () => {
    const bytes = await smartArtDocx(DIAGRAM)
    const zip = await JSZip.loadAsync(bytes)
    const layout = (await zip.file('word/diagrams/layout1.xml')!.async('string')).replace(
      'layout/orgChart1',
      'layout/hList1',
    )
    zip.file('word/diagrams/layout1.xml', layout)
    const doc = await parseDocx(await zip.generateAsync({ type: 'uint8array' }))
    expect(doc.blocks[0]!.diagramDisplay?.shapes.length).toBeGreaterThan(0)
    expect(doc.blocks[0]!.diagramDisplay?.diagram).toBeUndefined()
  })
})
