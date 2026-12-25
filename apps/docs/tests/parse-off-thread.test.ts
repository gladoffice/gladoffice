// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseDocx, readSections, saveDocx } from '@gladoffice/docx-engine'
import { parseDocxOffThread, type ParseWorkerRequest } from '../src/renderer/parse-off-thread'
import { createParseWorkerHandler } from '../src/renderer/parse-worker'
import { blocksToPmDoc, pmDocOptions, pmDocToSavePlan } from '@gladoffice/docs-core/editor/convert'

const fixture = () =>
  new Uint8Array(readFileSync(join(__dirname, 'pagination-corpus/docx/kitchen-sink.docx')))

describe('parse off the UI thread', () => {
  it('falls back to the inline parser where Worker is unavailable', async () => {
    expect(typeof Worker).toBe('undefined')
    const parsed = await parseDocxOffThread(fixture())
    expect(parsed.blocks.length).toBeGreaterThan(10)
  })

  it('the worker handoff (structured clone + transferred buffers) keeps the model usable', async () => {
    const bytes = fixture()
    const byteLength = bytes.byteLength
    const parsed = await parseDocx(bytes)
    // what the worker posts back: a clone with the source bytes and font buffers moved
    const clone = structuredClone(parsed, {
      transfer: [
        parsed.internal.originalBytes.buffer as ArrayBuffer,
        ...(parsed.embeddedFonts ?? []).map((f) => f.data.buffer as ArrayBuffer),
      ],
    })
    // the source bytes travelled with the clone (the caller's view is detached)
    expect(clone.internal.originalBytes.byteLength).toBe(byteLength)
    expect(bytes.byteLength).toBe(0)
    expect(clone.styles instanceof Map).toBe(true)
    const pm = blocksToPmDoc(clone.blocks, readSections(clone), pmDocOptions(clone))
    expect(pm.content?.length ?? 0).toBeGreaterThan(10)
    const plan = pmDocToSavePlan(pm, clone.blocks)
    const saved = await saveDocx(clone, plan.saveBlocks, {})
    // jsdom hands structuredClone results back from another realm; a real Worker
    // message lands in the page's own — re-wrap so JSZip's type check sees ours
    const reparsed = await parseDocx(new Uint8Array(saved))
    expect(reparsed.blocks.length).toBe(parsed.blocks.length)
    expect(reparsed.blocks.map((b) => b.docxIndex)).toEqual(parsed.blocks.map((b) => b.docxIndex))
  })
})

/** the module afresh, with a worker that runs the real handler, crashes on its first message or stays busy */
async function withWorker(crash = false, busy = false) {
  const sent: ParseWorkerRequest[] = []
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: ((e: MessageEvent) => void) | null = null
      onerror: (() => void) | null = null
      private handle = createParseWorkerHandler((msg) =>
        setTimeout(() => this.onmessage?.({ data: msg } as MessageEvent)),
      )
      postMessage(msg: ParseWorkerRequest, transfer: Transferable[]) {
        const data = structuredClone(msg, { transfer })
        sent.push(data)
        if (!busy) setTimeout(() => (crash ? this.onerror?.() : this.handle(data)))
      }
      terminate() {}
    },
  )
  vi.resetModules()
  const module = await import('../src/renderer/parse-off-thread')
  const stats = () =>
    (window as unknown as { __docsParseStats: { worker: number; inline: number } }).__docsParseStats
  return { ...module, sent, stats }
}

describe('a new document', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.doUnmock('../src/renderer/engine-on-use')
  })

  it('is made and parsed in the worker', async () => {
    const page = await withWorker()
    const parsed = await page.parseBlankOffThread()
    // its paragraph and its section
    expect(parsed.blocks).toHaveLength(2)
    expect(page.sent.map((msg) => 'source' in msg && 'blank' in msg.source)).toEqual([true])
    expect(page.stats()).toEqual({ worker: 1, inline: 0 })
  })

  it('does not wait for a file the worker still reads', async () => {
    const page = await withWorker(false, true)
    void page.parseDocxOffThread(fixture())
    await vi.waitFor(() => expect(page.sent).toHaveLength(1))
    expect((await page.parseBlankOffThread()).blocks).toHaveLength(2)
    expect(page.stats()).toEqual({ worker: 0, inline: 1 })
  })

  it('is made on the page after a worker crash, which loses a file', async () => {
    const page = await withWorker(true)
    expect((await page.parseBlankOffThread()).blocks).toHaveLength(2)
    expect(page.stats()).toEqual({ worker: 0, inline: 1 })
    await expect(page.parseDocxOffThread(fixture(), { owned: true })).rejects.toThrow(
      'parse worker failed',
    )
  })
})

it("a file the worker refuses shows the worker's reason when the page's parser cannot load", async () => {
  vi.doMock('../src/renderer/engine-on-use', () => {
    throw new Error('Failed to fetch dynamically imported module')
  })
  const page = await withWorker()
  await expect(page.parseDocxOffThread(new Uint8Array([1, 2, 3]))).rejects.toThrow(/zip/i)
  vi.unstubAllGlobals()
  vi.doUnmock('../src/renderer/engine-on-use')
})
