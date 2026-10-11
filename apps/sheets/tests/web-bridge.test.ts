// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The browser bridge between the Sheets controller and the shell: saves go through
// the shell's EditorHandle.save, and worker sessions are opened only when needed.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSheetsBridge } from '../src/web/bridge'

const worker = vi.hoisted(() => ({
  opened: [] as string[],
  closed: [] as string[],
  failOpen: new Set<string>(),
}))

vi.mock('@gladoffice/xlsx-wasm', () => ({
  XlsxWorkerClient: class {
    async open(_bytes: Uint8Array, name: string) {
      if (worker.failOpen.has(name)) throw new Error(`cannot open ${name}`)
      const sessionId = crypto.randomUUID()
      worker.opened.push(sessionId)
      return { sessionId, name, sheets: [] }
    }
    async close(sessionId: string) {
      worker.closed.push(sessionId)
    }
    dispose() {}
  },
}))
vi.mock('@gladoffice/xlsx-gateway/gateway/csv-import', () => ({
  blankXlsxBuffer: async () => new Uint8Array([1]).buffer,
  csvToXlsxBufferForOpen: vi.fn(),
  decodeCsvBuffer: vi.fn(),
}))
vi.mock('../src/web/archive-source', () => ({
  browserEntrySource: async () => ({}),
  applyBrowserPlan: async () => new Uint8Array([9, 9]),
}))
vi.mock('../src/web/save-plan', () => ({
  planWorkbookChanges: async () => ({ touchedEntries: [] }),
}))
vi.mock('../src/web/print-pages', () => ({
  pagesToPdf: vi.fn(),
  printPages: vi.fn(),
  removePrintFrame: vi.fn(),
}))
vi.mock('../src/web/screen-capture', () => ({ captureDisplayFrame: vi.fn() }))
vi.mock('../src/web/lazy-fonts', () => ({ loadValueFonts: vi.fn() }))
vi.mock('../src/shared/desktop-api', () => {
  const identity = { parse: (value: unknown) => value }
  return { workbookFileSchema: identity, workbookSaveRequestSchema: identity }
})

const book = (name = 'Book.xlsx') => ({
  id: name,
  name,
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  lastModified: 1,
})

async function mount() {
  const put = vi.fn(async () => {})
  const onDirty = vi.fn()
  const open = vi.fn(async () => [book('A.xlsx'), book('B.xlsx')])
  const bridge = await createSheetsBridge({
    file: book(),
    platform: { autosave: { put }, files: { open } } as never,
    lang: 'en',
    onDirty,
    onTitle: vi.fn(),
    exportFile: vi.fn(),
  } as never)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const api = (window as any).desktopApi
  const metadata = await api.selectWorkbook()
  // what App.tsx does when the shell asks for the bytes
  const requests: { background?: boolean }[] = []
  let reopen = false
  api.onCloseSaveRequest(async (request: { background?: boolean }) => {
    requests.push(request)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const web = (window as any).gladofficeWeb
    await web.runSave(() => api.saveWorkbookEdits({ sessionId: metadata.sessionId, reopen }))
    api.reportCloseSaveResult(true)
  })
  return {
    bridge,
    api,
    put,
    onDirty,
    requests,
    splitSave: () => {
      reopen = true
    },
  }
}

beforeEach(() => {
  worker.opened.length = 0
  worker.closed.length = 0
  worker.failOpen.clear()
})

describe('saving through the shell', () => {
  it('a save opens no worker session unless it is the first phase of a split save', async () => {
    const { bridge, splitSave } = await mount()
    const before = worker.opened.length
    expect((await bridge.save()).bytes).toEqual(new Uint8Array([9, 9]))
    expect(worker.opened.length).toBe(before)
    splitSave()
    await bridge.save()
    expect(worker.opened.length).toBe(before + 1)
    // the split save's snapshot session is released afterwards
    await vi.waitFor(() => expect(worker.closed).toContain(worker.opened.at(-1)))
  })

  it('saving never marks the tab unsaved and writes no recovery copy of its own', async () => {
    const { bridge, onDirty, put } = await mount()
    onDirty.mockClear()
    await bridge.save()
    await bridge.save({ background: true })
    expect(onDirty).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
  })

  it('a background capture reaches the editor as a background save request', async () => {
    const { bridge, requests } = await mount()
    await bridge.save()
    await bridge.save({ background: true })
    expect(requests).toEqual([{ background: false }, { background: true }])
  })

  it('each finished save step restarts the shell capture timeout', async () => {
    const { bridge } = await mount()
    const onProgress = vi.fn()
    await bridge.save({ onProgress })
    // started, then source read, plan built and archive written
    expect(onProgress).toHaveBeenCalledTimes(4)
  })

  it('a failing merge source closes the sessions already opened', async () => {
    const { api } = await mount()
    worker.failOpen.add('B.xlsx')
    const before = worker.opened.length
    await expect(api.selectWorkbooksForMerge()).rejects.toThrow('cannot open B.xlsx')
    const opened = worker.opened.slice(before)
    expect(opened).toHaveLength(1)
    expect(worker.closed).toEqual(opened)
    await expect(
      api.openWorkbookFilesForMerge([
        { name: 'A.xlsx', bytes: new Uint8Array([1]) },
        { name: 'B.xlsx', bytes: new Uint8Array([1]) },
      ]),
    ).rejects.toThrow('cannot open B.xlsx')
    expect(worker.closed).toEqual(worker.opened.slice(before))
  })

  it('a committed edit marks the tab unsaved; a count of zero does not', async () => {
    const { api, onDirty } = await mount()
    onDirty.mockClear()
    api.notifyPendingEdits(0)
    expect(onDirty).not.toHaveBeenCalled()
    api.notifyPendingEdits(1)
    expect(onDirty).toHaveBeenCalledWith(true)
  })
})
