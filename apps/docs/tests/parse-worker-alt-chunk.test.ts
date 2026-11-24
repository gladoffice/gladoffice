// SPDX-License-Identifier: Apache-2.0
// A document with an HTML altChunk is parsed once, in the worker; only the HTML
// conversion runs on the page (docs/spec/docs-alt-chunks.md).
import { afterEach, expect, it, vi } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import {
  parseDocxOffThread,
  setDocsAltChunkHtmlConverter,
  type ParseWorkerRequest,
  type ParseWorkerResponse,
} from '../src/renderer/parse-off-thread'
import { createParseWorkerHandler } from '../src/renderer/parse-worker'

/** a Worker that runs the parse worker's handler in this realm, messages cloned and async */
class InProcessWorker {
  onmessage: ((e: MessageEvent<ParseWorkerResponse>) => void) | null = null
  onerror: (() => void) | null = null
  private handle = createParseWorkerHandler((msg) =>
    setTimeout(() => this.onmessage?.({ data: structuredClone(msg) } as MessageEvent)),
  )
  postMessage(msg: ParseWorkerRequest) {
    setTimeout(() => this.handle(structuredClone(msg)))
  }
  terminate() {}
}

afterEach(() => {
  setDocsAltChunkHtmlConverter(null)
  vi.unstubAllGlobals()
})

it('an HTML altChunk document is parsed once, in the worker', async () => {
  vi.stubGlobal('Worker', InProcessWorker)
  // the page's converter (the Docs HTML import needs the DOM; its output is a docx)
  const convert = vi.fn((html: string) =>
    buildDocx({
      bodyXml: [...html.matchAll(/<(?:h1|p)>([^<]*)</g)]
        .map((m) => `<w:p><w:r><w:t>${m[1]}</w:t></w:r></w:p>`)
        .join(''),
    }),
  )
  setDocsAltChunkHtmlConverter(convert)
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:t>Before the chunk</w:t></w:r></w:p><w:altChunk r:id="rIdChunk"/>' +
      '<w:p><w:r><w:t>After the chunk</w:t></w:r></w:p>',
    extraRels:
      '<Relationship Id="rIdChunk" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk" Target="/word/afchunk.htm"/>',
    extraParts: [
      {
        path: 'word/afchunk.htm',
        xml: '<!DOCTYPE html><html><body><h1>Chunk title</h1><p>Chunk text.</p></body></html>',
        contentType: 'text/html',
      },
    ],
  })
  const stats = (window as unknown as { __docsParseStats: { worker: number; inline: number } })
    .__docsParseStats
  const before = { ...stats }
  const parsed = await parseDocxOffThread(bytes)
  expect(stats.worker - before.worker).toBe(1)
  expect(stats.inline - before.inline).toBe(0)
  expect(convert).toHaveBeenCalledTimes(1)
  const texts = parsed.blocks
    .filter((block) => !block.hidden)
    .map((block) => (block.runs ?? []).map((run) => run.text).join(''))
  expect(texts).toEqual(['Before the chunk', 'Chunk title', 'Chunk text.', 'After the chunk'])
  expect(parsed.blocks.filter((block) => block.altChunk)).toHaveLength(2)
})
