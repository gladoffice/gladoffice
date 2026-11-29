// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { parseDocx, type SaveBlock } from '@gladoffice/docx-engine'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { serveTimedWorker, type WorkerScope } from '@gladoffice/platform/timed-worker'
import {
  createDocxBuildHandler,
  runDocxBuild,
  type DocxBuildRequest,
  type PostedDocxBuild,
} from '../src/renderer/docx-build-jobs'

const fixture = new Uint8Array(
  readFileSync(new URL('../../../fixtures/docs/01-styles-headings.docx', import.meta.url)),
)

async function requestFor(bytes: Uint8Array = fixture): Promise<DocxBuildRequest> {
  const parsed = await parseDocx(bytes)
  return {
    parsed,
    saveBlocks: parsed.blocks.flatMap(({ docxIndex, hidden }) =>
      hidden || docxIndex === null ? [] : [{ kind: 'original', docxIndex }],
    ),
    options: {},
    pmJson: { type: 'doc', content: [] },
  }
}

class FakeWorker {
  static instances: FakeWorker[] = []
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  readonly requests: PostedDocxBuild[] = []
  readonly transfers: number[] = []
  private readonly scope: WorkerScope = {
    onmessage: null,
    postMessage: (data, transfer) => {
      const copy = structuredClone(data, { transfer })
      if (transfer?.length) this.transfers.push(transfer.length)
      queueMicrotask(() => this.onmessage?.({ data: copy } as MessageEvent))
    },
  }

  constructor() {
    FakeWorker.instances.push(this)
    serveTimedWorker(createDocxBuildHandler(), this.scope)
  }

  postMessage(data: { request: PostedDocxBuild }, transfer: Transferable[]) {
    const copy = structuredClone(data, { transfer })
    this.requests.push(copy.request)
    queueMicrotask(() => this.scope.onmessage?.({ data: copy } as MessageEvent))
  }

  terminate() {
    this.scope.onmessage = null
  }

  crash() {
    this.onerror?.({ preventDefault() {} } as ErrorEvent)
  }
}

async function onPage() {
  vi.resetModules()
  vi.stubGlobal('document', {})
  vi.stubGlobal('Worker', FakeWorker)
  return import('../src/renderer/docx-build-off-thread')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  FakeWorker.instances = []
})

it("the Docs save build in a worker writes the page's bytes", async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-29T12:00:00Z'))
  const request = await requestFor()
  request.saveBlocks = request.saveBlocks.map((block, i) =>
    block.kind === 'original' && i < 3
      ? new Proxy<SaveBlock>(
          {
            kind: 'generated',
            docxIndex: block.docxIndex,
            block: { type: 'paragraph', runs: [{ text: `Edited paragraph ${i + 1}` }] },
          },
          {},
        )
      : block,
  )
  request.options = new Proxy({ pageColor: 'FFF2CC' }, {})
  request.docInfo = new Proxy({ title: 'Quarterly report' }, {})
  const inline = await runDocxBuild(request)

  const { buildDocxOffThread } = await onPage()
  const saved = await buildDocxOffThread(request)
  expect(saved).toEqual(inline)
  expect(readDocInfo(saved).title).toBe('Quarterly report')
  expect((await parseDocx(saved)).internal.documentXml).toContain('Edited paragraph 3')
})

it('the parsed document goes to the save worker once', async () => {
  const request = await requestFor(await runDocxBuild(await requestFor()))
  expect(await runDocxBuild(request)).toBe(request.parsed.internal.originalBytes)
  const { buildDocxOffThread } = await onPage()
  const first = await buildDocxOffThread(request)
  const second = await buildDocxOffThread(request)
  const worker = FakeWorker.instances[0]!
  expect(worker.requests.map(({ parsed }) => !!parsed)).toEqual([true, false])
  expect(worker.transfers).toEqual([1, 1])
  expect(second).toEqual(first)
  expect(request.parsed.internal.originalBytes).toEqual(first)

  for (let i = 0; i < 3; i++) await buildDocxOffThread(await requestFor(first))
  expect(await buildDocxOffThread(request)).toEqual(first)
  expect(worker.requests.slice(-2).map(({ parsed }) => !!parsed)).toEqual([false, true])

  worker.crash()
  expect(await buildDocxOffThread(request)).toEqual(first)
  expect(FakeWorker.instances[1]!.requests.at(-1)?.parsed).toBeDefined()
})

it('the Docs save build on the page only posts to the worker', async () => {
  const request = await requestFor()
  request.saveBlocks = [{ kind: 'original', docxIndex: -1 }]
  const { buildDocxOffThread } = await onPage()
  const failed = buildDocxOffThread(request)
  expect(FakeWorker.instances[0]!.requests).toHaveLength(1)
  // The handler runs without access to a page.
  vi.stubGlobal('document', undefined)
  await expect(failed).rejects.toMatchObject({ name: 'Error', message: 'invalid docxIndex -1' })
  request.saveBlocks = []
  expect(await buildDocxOffThread(request)).toEqual(await runDocxBuild(request))
  expect(FakeWorker.instances).toHaveLength(1)
  expect(FakeWorker.instances[0]!.requests).toHaveLength(1)
})
