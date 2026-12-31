// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import JSZip from 'jszip'
import {
  applySectionSettings,
  parseDocx,
  readSections,
  saveDocx,
  type SectionSettings,
} from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { executeTool } from '@gladoffice/docs-core/ai/tools'
import { applySectPrRewrites } from '@gladoffice/docs-core/editor/section-save'
import type { Diagram } from '@gladoffice/diagram-core'
import { relIdsXml, SMARTART_PARTS, smartArtPartXmls } from '@gladoffice/diagram-core/ooxml'

/**
 * A mid-document section-break paragraph that carries text is a normal
 * paragraph: editing its text regenerates it with the old sectPr riding in
 * rawPPr. A Layout / set_page_setup change on that section must still reach
 * the file, whether or not the paragraph itself was edited in the same session.
 */

const NUM_IDS = { bullet: null, ordered: null }

const SECTION_P =
  '<w:p><w:pPr><w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="12240" w:h="15840"/>' +
  '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
  '</w:sectPr></w:pPr><w:r><w:t>Last line of section one</w:t></w:r></w:p>'
const PLAIN_P = '<w:p><w:r><w:t>Section two text</w:t></w:r></w:p>'
const BODY = `<w:p><w:r><w:t>Intro</w:t></w:r></w:p>${SECTION_P}${PLAIN_P}`

const LANDSCAPE: Partial<SectionSettings> = {
  pageWidth: 15840,
  pageHeight: 12240,
  orientation: 'landscape',
  marginLeft: 720,
  marginRight: 720,
}

async function saveWithLayoutChange(ops: unknown[]) {
  const { editorExtensions } = await import('@gladoffice/docs-core/editor/extensions')
  const parsed = await parseDocx(await buildDocx({ bodyXml: BODY }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  if (ops.length > 0) {
    const exec = await executeTool(editor, { id: 't', name: 'apply_ops', input: { ops } }, NUM_IDS)
    expect(exec.isError).toBeFalsy()
  }
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  editor.destroy()

  const sec = readSections(parsed)[0]!
  const blk = parsed.blocks.find((b) => b.docxIndex === sec.lastBlockIndex)!
  const rewrites = new Map([
    [
      sec.lastBlockIndex,
      {
        from: sec.sectPrXml,
        to: applySectionSettings(sec.sectPrXml, { ...sec.settings, ...LANDSCAPE }),
        originalXml: blk.originalXml!,
      },
    ],
  ])
  const saveBlocks = applySectPrRewrites(plan.saveBlocks, plan.saveBlockIndexByDocx, rewrites)
  const saved = await saveDocx(parsed, saveBlocks)
  const zip = await JSZip.loadAsync(saved)
  const xml = await zip.file('word/document.xml')!.async('string')
  return { plan, xml }
}

const firstSectPr = (xml: string) => xml.match(/<w:sectPr[\s\S]*?<\/w:sectPr>/)![0]

describe('section layout change on the break paragraph', () => {
  it('reaches the file when the paragraph is untouched', async () => {
    const { xml } = await saveWithLayoutChange([])
    const sectPr = firstSectPr(xml)
    expect(sectPr).toContain('w:orient="landscape"')
    expect(sectPr).toContain('w:w="15840" w:h="12240"')
    expect(sectPr).toContain('w:left="720"')
  })

  it('reaches an editor-built xml fragment that lost its docxIndex', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY }))
    const sec = readSections(parsed)[0]!
    const blk = parsed.blocks.find((b) => b.docxIndex === sec.lastBlockIndex)!
    const to = applySectionSettings(sec.sectPrXml, { ...sec.settings, ...LANDSCAPE })
    const rewrites = new Map([
      [sec.lastBlockIndex, { from: sec.sectPrXml, to, originalXml: blk.originalXml! }],
    ])
    const blocks = applySectPrRewrites(
      [
        { kind: 'original', docxIndex: 0 },
        { kind: 'xml', xml: blk.originalXml! },
      ],
      new Map([
        [0, 0],
        [sec.lastBlockIndex, 1],
      ]),
      rewrites,
    )
    expect(blocks[1]).toMatchObject({ kind: 'xml' })
    expect((blocks[1] as { xml: string }).xml).toContain('w:orient="landscape"')
  })

  it('reaches a paragraph restyled in the same session', () => {
    const [from, to] = ['<w:sectPr/>', '<w:sectPr><w:cols w:num="2"/></w:sectPr>']
    const pPr = (inner: string) => `<w:pPr>${inner}</w:pPr>`
    const blocks = applySectPrRewrites(
      [
        {
          kind: 'generated',
          block: { type: 'heading', runs: [], rawPPr: pPr(from), restyled: true },
        },
      ],
      new Map([[4, 0]]),
      new Map([[4, { from, to, originalXml: '' }]]),
    )
    expect(blocks[0]).toMatchObject({ block: { rawPPr: pPr(to) } })
  })

  it('reaches the file when the paragraph text was edited in the same session', async () => {
    const { plan, xml } = await saveWithLayoutChange([
      {
        op: 'findReplace',
        find: 'Last line of section one',
        replace: 'Last line of section one, edited',
        matchCase: true,
      },
    ])
    expect(plan.saveBlocks[1]?.kind).toBe('generated')
    expect(xml).toContain('Last line of section one, edited')
    const sectPr = firstSectPr(xml)
    expect(sectPr).toContain('w:orient="landscape"')
    expect(sectPr).toContain('w:w="15840" w:h="12240"')
    expect(sectPr).toContain('w:left="720"')
    expect(xml.match(/<w:sectPr/g)).toHaveLength(2)
  })

  it('reaches a section break kept in an edited SmartArt’s paragraph', async () => {
    const diagram: Diagram = {
      layout: 'basic-list',
      nodes: [{ id: 'a', text: 'One', level: 0 }],
    }
    const parts = smartArtPartXmls(diagram, 1, 480, 288, 'rId44')
    const names = ['data', 'layout', 'quickStyle', 'colors', 'drawing'] as const
    const drawing =
      '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="4572000" cy="2743200"/>' +
      '<wp:docPr id="1" name="Diagram 1"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      relIdsXml({ dm: 'rId40', lo: 'rId41', qs: 'rId42', cs: 'rId43' }) +
      '</a:graphic></wp:inline></w:drawing></w:r>'
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p><w:r><w:t>Intro</w:t></w:r></w:p>${SECTION_P.replace('</w:r></w:p>', `</w:r>${drawing}</w:p>`)}${PLAIN_P}`,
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
      }),
    )
    const { editorExtensions } = await import('@gladoffice/docs-core/editor/extensions')
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
    })
    editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
    const exec = await executeTool(
      editor,
      {
        id: 't',
        name: 'edit_smart_art',
        input: { blockIndex: 1, ops: [{ op: 'add', text: 'Two' }] },
      },
      NUM_IDS,
    )
    expect(exec.isError, exec.output).toBeFalsy()
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    editor.destroy()
    const sec = readSections(parsed)[0]!
    const blk = parsed.blocks.find((b) => b.docxIndex === sec.lastBlockIndex)!
    const to = applySectionSettings(sec.sectPrXml, { ...sec.settings, ...LANDSCAPE })
    const rewrites = new Map([
      [sec.lastBlockIndex, { from: sec.sectPrXml, to, originalXml: blk.originalXml! }],
    ])
    const saved = await saveDocx(
      parsed,
      applySectPrRewrites(plan.saveBlocks, plan.saveBlockIndexByDocx, rewrites),
    )
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    expect(xml).not.toContain('r:dm="rId40"')
    expect(firstSectPr(xml)).toContain('w:orient="landscape"')
    expect(xml).toContain('Last line of section one')
  })
})
