// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Paragraph properties rebuilt from the model never break out of their XML
// attribute: drop cap, frame, tab, text direction and alignment values are
// validated (enums, whole numbers) or escaped before they are written.
import { describe, expect, it } from 'vitest'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { generateParagraphXml, parseDocx, saveDocx } from '../src/index'
import type { GeneratedBlock } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const BREAK = 'x"/><w:r><w:t>INJECTED</w:t></w:r><w:y a="'
const ctx = { headingStyleIds: new Map<number, string>(), allocateHyperlinkRel: () => 'rId99' }

function xmlOf(format: Record<string, unknown>): string {
  const block = { type: 'paragraph', runs: [{ text: 'text' }], format } as unknown as GeneratedBlock
  return generateParagraphXml(block, ctx as never)
}

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

/** jsdom's XML parser (the engine compiles without DOM types) */
interface XmlParser {
  parseFromString(
    xml: string,
    type: string,
  ): { getElementsByTagName(n: string): ArrayLike<unknown> }
}
const { DOMParser } = globalThis as unknown as { DOMParser: new () => XmlParser }

function wellFormed(xml: string): boolean {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  return doc.getElementsByTagName('parsererror').length === 0
}

describe('Docs save escapes paragraph property values', () => {
  it('Docs save validates drop cap, frame, tab, text direction and alignment values', () => {
    const cases: Record<string, unknown>[] = [
      { dropCap: { type: BREAK, lines: BREAK } },
      {
        frame: {
          wTwips: BREAK,
          hTwips: 200,
          hRule: BREAK,
          xTwips: BREAK,
          yTwips: 0,
          wrap: BREAK,
          vAnchor: BREAK,
          hAnchor: BREAK,
          xAlign: BREAK,
          yAlign: BREAK,
        },
      },
      { tabStops: [{ val: BREAK, pos: BREAK, leader: BREAK }] },
      { textDirection: BREAK },
      { align: BREAK },
    ]
    for (const format of cases) {
      const xml = xmlOf(format)
      expect(xml).not.toContain('<w:t>INJECTED</w:t>')
      expect(wellFormed(`<w:body ${W_NS}>${xml}</w:body>`)).toBe(true)
      expect(xml).not.toContain('NaN')
    }
  })

  it('Docs save keeps valid drop cap, frame and tab values', () => {
    expect(xmlOf({ dropCap: { type: 'margin', lines: 4 } })).toContain(
      '<w:framePr w:dropCap="margin" w:lines="4" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/>',
    )
    const frame = xmlOf({
      frame: {
        wTwips: 2000,
        xTwips: 10,
        yTwips: 20,
        wrap: 'around',
        hAnchor: 'margin',
        xAlign: 'center',
      },
    })
    expect(frame).toContain(
      '<w:framePr w:w="2000" w:wrap="around" w:vAnchor="page" w:hAnchor="margin" w:x="10" w:xAlign="center" w:y="20"/>',
    )
    expect(xmlOf({ tabStops: [{ val: 'right', pos: 9360, leader: 'dot' }] })).toContain(
      '<w:tab w:val="right" w:pos="9360" w:leader="dot"/>',
    )
    expect(xmlOf({ textDirection: 'tbRl' })).toContain('<w:textDirection w:val="tbRl"/>')
    expect(xmlOf({ align: 'center' })).toContain('<w:jc w:val="center"/>')
  })

  it('Docs save keeps a document whose own frame values carry quotes well-formed', async () => {
    const q = 'drop&quot;/&gt;&lt;w:t&gt;INJECTED&lt;/w:t&gt;&lt;w:y a=&quot;'
    const body =
      `<w:p><w:pPr><w:framePr w:dropCap="${q}" w:lines="${q}" w:wrap="${q}"/></w:pPr><w:r><w:t>a</w:t></w:r></w:p>` +
      `<w:p><w:pPr><w:framePr w:w="2000" w:x="0" w:y="0" w:wrap="${q}" w:hAnchor="${q}" w:xAlign="${q}"/></w:pPr><w:r><w:t>b</w:t></w:r></w:p>` +
      `<w:p><w:pPr><w:tabs><w:tab w:val="${q}" w:pos="${q}"/></w:tabs><w:textDirection w:val="${q}"/><w:jc w:val="${q}"/></w:pPr><w:r><w:t>c</w:t></w:r></w:p>`
    const doc = await parseDocx(await buildDocx({ bodyXml: body }))
    // every paragraph is rebuilt from the model (an edited document)
    const saved = await saveDocx(
      doc,
      doc.blocks.map((b) => ({
        kind: 'generated' as const,
        block: { type: 'paragraph', runs: [{ text: 'x' }], format: b.format } as GeneratedBlock,
      })) as never,
    )
    const xml = strFromU8(unzipSync(saved)['word/document.xml']!)
    expect(xml).not.toContain('<w:t>INJECTED</w:t>')
    expect(wellFormed(xml)).toBe(true)
    // the reopened file still parses
    const files = unzipSync(saved)
    files['word/document.xml'] = strToU8(xml)
    await expect(parseDocx(zipSync(files))).resolves.toBeDefined()
  })
})
