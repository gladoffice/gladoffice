// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 4; docs/spec/shell.md, Settings › Region (owner decision 2026-12-07)
import JSZip from 'jszip'
import { afterEach, expect, it, vi } from 'vitest'
import { readSections } from '@gladoffice/docx-engine'
import { REGION_KEY } from '@gladoffice/platform/region'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blankDocxBytes } from '../src/renderer/file-load'
import { parseDocxOffThread, type ParseWorkerRequest } from '../src/renderer/parse-off-thread'
import { createParseWorkerHandler } from '../src/renderer/parse-worker'

const pgSz = async (bytes: Uint8Array) =>
  (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
})

it("a new document and a file without a page size take the Region's paper, in the worker too", async () => {
  localStorage.setItem(REGION_KEY, 'DE')
  expect(await pgSz(await blankDocxBytes())).toContain('<w:pgSz w:w="11906" w:h="16838"/>')
  localStorage.setItem(REGION_KEY, 'US')
  expect(await pgSz(await blankDocxBytes())).toContain('<w:pgSz w:w="12240" w:h="15840"/>')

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
  expect(sent.some((msg) => 'paper' in msg && msg.paper === 'Letter')).toBe(true)
  // the worker parsed it, not the page after a failure
  expect(stats.worker).toBe(before + 1)
  expect(readSections(parsed)[0].settings.pageWidth).toBe(12240)
})
