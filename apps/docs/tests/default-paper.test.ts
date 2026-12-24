// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 4; docs/spec/shell.md, Settings › Region (owner decision 2026-12-07)
import JSZip from 'jszip'
import { afterEach, expect, it, vi } from 'vitest'
import { readSections } from '@gladoffice/docx-engine'
import { REGION_KEY } from '@gladoffice/platform/region'
import { DEFAULT_PAPER_KEY } from '@gladoffice/platform/region-settings'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import {
  parseBlankOffThread,
  parseDocxOffThread,
  type ParseWorkerRequest,
} from '../src/renderer/parse-off-thread'
import { createParseWorkerHandler } from '../src/renderer/parse-worker'

const documentXml = async (bytes: Uint8Array) =>
  (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
const newDocument = async () => documentXml((await parseBlankOffThread()).internal.originalBytes)

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
})

it("a new document and a file without a page size take the Region's paper, in the worker too", async () => {
  localStorage.setItem(REGION_KEY, 'DE')
  expect(await newDocument()).toContain('<w:pgSz w:w="11906" w:h="16838"/>')
  localStorage.setItem(REGION_KEY, 'US')
  expect(await newDocument()).toContain('<w:pgSz w:w="12240" w:h="15840"/>')

  const zip = await JSZip.loadAsync(await buildDocx({ bodyXml: '<w:p/>' }))
  const xml = await zip.file('word/document.xml')!.async('string')
  zip.file('word/document.xml', xml.replace(/<w:pgSz[^>]*\/>/, ''))
  const bytes = await zip.generateAsync({ type: 'uint8array' })
  // without a worker the page parses it
  vi.stubGlobal('Worker', undefined)
  expect(readSections(await parseDocxOffThread(bytes.slice()))[0].settings.pageWidth).toBe(12240)

  const sent: ParseWorkerRequest[] = []
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: ((e: MessageEvent) => void) | null = null
      onerror = null
      private handle = createParseWorkerHandler((msg) =>
        setTimeout(() => this.onmessage?.({ data: msg } as MessageEvent)),
      )
      postMessage(msg: ParseWorkerRequest) {
        sent.push(msg)
        setTimeout(() => this.handle(msg))
      }
      terminate() {}
    },
  )
  const stats = (window as unknown as { __docsParseStats: { worker: number } }).__docsParseStats
  const before = stats.worker
  const parsed = await parseDocxOffThread(bytes)
  expect(sent.some((msg) => 'paper' in msg && msg.paper.w === 12240)).toBe(true)
  // the worker parsed it, not the page after a failure
  expect(stats.worker).toBe(before + 1)
  expect(readSections(parsed)[0].settings.pageWidth).toBe(12240)
})

const withoutPageSize = async () => {
  const zip = await JSZip.loadAsync(await buildDocx({ bodyXml: '<w:p/>' }))
  const xml = await zip.file('word/document.xml')!.async('string')
  zip.file('word/document.xml', xml.replace(/<w:pgSz[^>]*\/>/, ''))
  return zip.generateAsync({ type: 'uint8array' })
}

it('a chosen default paper wins for a new document and a section without a size', async () => {
  localStorage.setItem(REGION_KEY, 'US')
  localStorage.setItem(DEFAULT_PAPER_KEY, 'a5')
  expect(await newDocument()).toContain('<w:pgSz w:w="8391" w:h="11906"/>')
  // a fresh module, with no worker the test before left: the page parses it
  vi.stubGlobal('Worker', undefined)
  vi.resetModules()
  const inline = await import('../src/renderer/parse-off-thread')
  const [section] = readSections(await inline.parseDocxOffThread(await withoutPageSize()))
  expect([section.settings.pageWidth, section.settings.pageHeight]).toEqual([8391, 11906])
})

it('a section with a size keeps it', async () => {
  localStorage.setItem(DEFAULT_PAPER_KEY, 'legal')
  const parsed = await parseDocxOffThread(await buildDocx({ bodyXml: '<w:p/>' }))
  expect(readSections(parsed)[0].settings.pageWidth).toBe(11906)
})

it('a Markdown or HTML table fits the text width of the default paper', async () => {
  localStorage.setItem(DEFAULT_PAPER_KEY, 'a5')
  const { importMarkdownFile } = await import('../src/renderer/markdown-files')
  const { htmlToDocxBytes } = await import('../src/renderer/html-import')
  const markdown = await importMarkdownFile(
    new TextEncoder().encode('| A | B |\n|---|---|\n| 1 | 2 |\n'),
  )
  if (!markdown.ok) throw new Error('the Markdown import failed')
  const html = await htmlToDocxBytes(
    '<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>',
  )
  for (const bytes of [markdown.docxBytes, html!]) {
    const xml = await documentXml(bytes)
    const grid = [...xml.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((match) => Number(match[1]))
    expect(grid).toHaveLength(2)
    // A5 is 8391 twips wide, less two 1440-twip margins
    expect(grid.reduce((sum, width) => sum + width, 0)).toBeLessThanOrEqual(8391 - 2 * 1440)
  }
})
