// SPDX-License-Identifier: Apache-2.0
// The Markdown and HTML limits of the Docs import and the XML part limit of the Docs
// mount (docs/spec/quality.md, Malformed files).
import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { MARKUP_LIMITS } from '@gladoffice/markdown-docx/off-thread'
import { MAX_XML_PART_BYTES } from '@gladoffice/platform/zip-parts'
import { importMarkdownFile } from '../src/renderer/markdown-files'
import { importHtml } from '../src/renderer/html-import'
import { DocsFormatError, validateDocsFamily } from '../src/web/docs-formats'

const codes = (result: { ok: boolean; diagnostics?: { code: string }[] }) =>
  result.ok ? [] : (result.diagnostics ?? []).map((item) => item.code)

describe('Docs import limits', () => {
  it('a Markdown file over the size limit is refused before parsing', async () => {
    const big = new Uint8Array(MARKUP_LIMITS.maxChars + 1).fill(0x78)
    expect(codes(await importMarkdownFile(big))).toEqual(['file-too-large'])
    expect(codes(await importHtml('x'.repeat(MARKUP_LIMITS.maxChars + 1)))).toEqual([
      'file-too-large',
    ])
  })

  it('a deeply nested list is refused before parsing', async () => {
    const lists = Array.from({ length: 1000 }, (_, i) => `${'  '.repeat(i)}- item ${i}`).join('\n')
    expect(codes(await importMarkdownFile(strToU8(lists)))).toEqual(['file-too-complex'])
  })

  it('an HTML page with too many elements is refused', async () => {
    const page = '<p>'.repeat(MARKUP_LIMITS.maxHtmlElements + 1)
    expect(codes(await importHtml(page))).toEqual(['file-too-complex'])
    const deep = `<div>${'<section>'.repeat(MARKUP_LIMITS.maxHtmlDepth)}x</div>`
    expect(codes(await importHtml(deep))).toEqual(['file-too-complex'])
  })

  it('opens ordinary Markdown and HTML as before', async () => {
    expect((await importMarkdownFile(strToU8('# Title\n\nSome *text*.\n'))).ok).toBe(true)
    expect((await importHtml('<h1>Title</h1><p>Some <em>text</em>.</p>')).ok).toBe(true)
  })
})

describe('Docs mount XML part limit', () => {
  it('an XML part over 64 MiB is refused before the engines', async () => {
    const zip = zipSync({
      '[Content_Types].xml': strToU8('<Types/>'),
      'word/document.xml': strToU8('<w:document/>'),
    })
    // declare the main part bigger than the limit, in both of its headers
    const view = new DataView(zip.buffer)
    let eocd = zip.length - 22
    while (view.getUint32(eocd, true) !== 0x06054b50) eocd--
    let pos = view.getUint32(eocd + 16, true)
    for (let i = 0; i < 2; i++) {
      const nameLength = view.getUint16(pos + 28, true)
      if (
        new TextDecoder().decode(zip.subarray(pos + 46, pos + 46 + nameLength)) ===
        'word/document.xml'
      ) {
        view.setUint32(pos + 24, MAX_XML_PART_BYTES + 1, true)
        view.setUint32(view.getUint32(pos + 42, true) + 22, MAX_XML_PART_BYTES + 1, true)
      }
      pos += 46 + nameLength + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true)
    }
    const refused = await validateDocsFamily(zip, 'docx').catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(DocsFormatError)
    expect(refused).toMatchObject({ key: 'appDocsPartTooLarge', params: { limit: '64' } })
  })
})
