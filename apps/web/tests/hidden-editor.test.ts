// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { MessageChannel } from 'node:worker_threads'
import { afterEach, expect, it, vi } from 'vitest'
import {
  platform,
  type EditorContext,
  type EditorHandle,
  type OfficeFile,
} from '@gladoffice/platform'
import { pageSheetsEngines } from '@gladoffice/platform/native-sheets-engines'
import { openHidden } from '../src/hidden-editor'

const ended = vi.hoisted(() => [] as string[][])
vi.mock('@gladoffice/platform/native-sheets-engines', async (original) => ({
  ...(await original<object>()),
  endSheetsEngines: vi.fn(async (ids: Set<string>) => void ended.push([...ids])),
}))

// the runtime's channel is the platform's; node's ports behave like the browser's here
vi.stubGlobal('MessageChannel', MessageChannel)

const source = (name: string): OfficeFile => ({
  id: 'source',
  name,
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: '',
  lastModified: 1,
})
const out = (name: string): OfficeFile => ({
  id: 'out',
  name,
  bytes: new Uint8Array([9]),
  mimeType: 'text/plain',
  lastModified: 2,
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

const expectHidden = (element: HTMLElement) => {
  expect(element.style.opacity).toBe('0')
  expect(element.style.pointerEvents).toBe('none')
  expect(parseInt(element.style.width)).toBe(1280)
  expect(parseInt(element.style.height)).toBe(900)
  expect(element.hasAttribute('inert')).toBe(true)
  expect(element.getAttribute('aria-hidden')).toBe('true')
  expect(element.tabIndex).toBe(-1)
}

it('a page kind mounts out of sight and its dialogs are recorded, not shown', async () => {
  const alert = vi.spyOn(platform.dialogs, 'alert')
  const confirm = vi.spyOn(platform.dialogs, 'confirm')
  const setSetting = vi.spyOn(platform.settings, 'set')
  const put = vi.spyOn(platform.autosave, 'put')
  const exportFile = vi.spyOn(platform.files, 'export')
  let context: EditorContext | undefined
  let container: HTMLElement | undefined
  const handle = {
    save: vi.fn(async () => out('voice.mp3')),
    saveFormats: () => [{ id: 'mp3', extensions: ['mp3'], mimeType: 'audio/mpeg' }],
    exportFormats: () => [{ id: 'wav', extensions: ['wav'], mimeType: 'audio/wav' }],
    exportAs: vi.fn(async (_format: string, options?: { onProgress?(p: unknown): void }) => {
      options?.onProgress?.({ done: 1, total: 2 })
      return out('voice.wav')
    }),
    setTheme: vi.fn(),
    dispose: vi.fn(),
  } satisfies EditorHandle
  const mountEditor = vi.fn(async (at: HTMLElement, given: EditorContext) => {
    container = at
    context = given
    await given.platform.dialogs.alert('Two tracks were muted.')
    expect(await given.platform.dialogs.confirm('Go on?')).toBe(true)
    await given.platform.settings.set('audio-last', 1)
    await given.platform.autosave.put(out('copy'))
    await given.platform.files.export(out('elsewhere'))
    return handle
  })
  const editor = await openHidden(source('voice.wav'), 'audio', {
    lang: 'de',
    pageEditor: async () => ({ mountEditor }),
  })
  expectHidden(container!)
  expect(container!.isConnected).toBe(true)
  expect(context).toMatchObject({ lang: 'de', file: { name: 'voice.wav' } })
  expect(context!.agentSessionId).toMatch(/.{8,}/)
  expect(handle.setTheme).toHaveBeenCalledWith('light')
  // recorded, not shown; nothing written
  expect(editor.notes).toEqual(['Two tracks were muted.'])
  for (const spy of [alert, confirm, setSetting, put, exportFile])
    expect(spy).not.toHaveBeenCalled()

  expect(editor.saveFormats().map((format) => format.id)).toEqual(['mp3'])
  expect((await editor.exportFormats()).map((format) => format.id)).toEqual(['wav'])
  expect((await editor.save('mp3', { bitrate: 128 })).name).toBe('voice.mp3')
  expect(handle.save).toHaveBeenCalledWith(
    expect.objectContaining({ format: 'mp3', agent: true, settings: { bitrate: 128 } }),
  )
  const progress = vi.fn()
  expect((await editor.exportAs('wav', progress)).name).toBe('voice.wav')
  expect(progress).toHaveBeenCalledWith(1, 2)

  await editor.dispose()
  expect(handle.dispose).toHaveBeenCalledOnce()
  expect(container!.isConnected).toBe(false)
  await editor.dispose()
  expect(handle.dispose).toHaveBeenCalledOnce()
})

it('a page kind that cannot open its file fails with the editor reason and leaves nothing', async () => {
  const error = await openHidden(source('broken.mp3'), 'audio', {
    lang: 'en',
    pageEditor: async () => ({
      mountEditor: async (_at: HTMLElement, given: EditorContext) => {
        given.onOpenFailed?.('This sound file is damaged.')
        return { save: async () => out('x'), dispose() {} }
      },
    }),
  }).catch((caught: unknown) => caught)
  expect(error).toMatchObject({ reason: 'failed', message: 'This sound file is damaged.' })
  expect(document.querySelector('.hidden-editor')).toBeNull()
})

it("a workbook under Excel's own password opens unseen, as the package inside", async () => {
  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const own = join(import.meta.dirname, '../../../e2e/fixtures/protected/excel-own.xlsx')
  const file = { ...source('Budget.xlsx'), bytes: new Uint8Array(readFileSync(own)) }
  let given: OfficeFile | undefined
  // any page editor stands in for the frame: it is handed the same file
  const editor = await openHidden(file, 'audio', {
    lang: 'en',
    pageEditor: async () => ({
      mountEditor: async (_at: HTMLElement, context: EditorContext) => {
        given = context.file
        return { save: async () => out('x'), dispose() {} }
      },
    }),
  })
  expect(given).toMatchObject({ name: 'Budget.xlsx' })
  expect([...given!.bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 3, 4])
  await editor.dispose()
})

it('a file with a password fails with that reason instead of an unseen prompt', async () => {
  const { readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const fixture = '../../../packages/docs-core/tests/fixtures/encrypted/agile.docx'
  const bytes = new Uint8Array(readFileSync(join(import.meta.dirname, fixture)))
  const file = { ...source('Budget.xlsx'), bytes }
  await expect(openHidden(file, 'sheets', { lang: 'en' })).rejects.toMatchObject({
    reason: 'failed',
    message: expect.stringMatching(/protected with a password/),
  })
  expect(document.querySelector('iframe')).toBeNull()

  // a message that holds a protected attachment is not one itself
  const mountEditor = vi.fn(async () => {
    throw new Error('the viewer read it')
  })
  await expect(
    openHidden({ ...file, name: 'Payroll.msg' }, 'email', {
      lang: 'en',
      pageEditor: async () => ({ mountEditor }),
    }),
  ).rejects.toMatchObject({ message: 'the viewer read it' })
})

it('an island kind mounts in a hidden frame and talks only to its caller', async () => {
  const opening = openHidden(source('Data.xlsx'), 'sheets', { lang: 'fr', retryMs: 5 })
  const frame = await vi.waitFor(() => {
    const found = document.querySelector('iframe')
    if (!found) throw new Error('no frame yet')
    return found
  })
  expectHidden(frame)
  expect(frame.src).toMatch(/editor\.html$/)
  const post = vi.fn()
  Object.defineProperty(frame.contentWindow!, 'postMessage', { value: post, configurable: true })
  window.dispatchEvent(
    new MessageEvent('message', {
      origin: location.origin,
      source: frame.contentWindow,
      data: { type: 'ready' },
    }),
  )
  await vi.waitFor(() => expect(post).toHaveBeenCalled())
  const [initialize, , transfer] = post.mock.calls[0]!
  expect(initialize).toMatchObject({
    type: 'initialize',
    kind: 'sheets',
    theme: 'light',
    lang: 'fr',
    ai: false,
    conversion: true,
    file: { name: 'Data.xlsx' },
  })
  const port = (transfer as MessagePort[])[0]!
  const received: Array<Record<string, unknown>> = []
  ;(port as unknown as MessageChannel['port1']).on('message', (data: Record<string, unknown>) =>
    received.push(data),
  )
  // a tab's messages reach no tab
  port.postMessage({ type: 'title', title: 'Data' })
  port.postMessage({ type: 'dirty', dirty: true })
  port.postMessage({ type: 'new-document', kind: 'docs' })
  port.postMessage({
    type: 'save-formats',
    formats: [{ id: 'csv', extensions: ['csv'], mimeType: 'text/csv' }],
  })
  port.postMessage({ type: 'mounted' })
  const editor = await opening
  expect(editor.saveFormats().map((format) => format.id)).toEqual(['csv'])

  const saving = editor.save('csv', { quality: 50 })
  const serialize = async (count: number) => {
    await vi.waitFor(() =>
      expect(received.filter((message) => message.type === 'serialize')).toHaveLength(count),
    )
    return received.filter((message) => message.type === 'serialize')[count - 1]!
  }
  const first = await serialize(1)
  expect(first).toMatchObject({ format: 'csv', agent: true, settings: { quality: 50 } })
  // still opening: asked again
  port.postMessage({ type: 'failed', requestId: first.requestId, message: '', notReady: true })
  const second = await serialize(2)
  port.postMessage({ type: 'capture-progress', requestId: second.requestId })
  port.postMessage({ type: 'serialized', requestId: second.requestId, file: out('Data.csv') })
  expect((await saving).name).toBe('Data.csv')

  // the export list is asked with the control's empty request; an export still opening is
  // asked again, and one the editor does not offer is `unsupported`
  const agentRequests = () => received.filter((message) => message.type === 'agent-request')
  const listing = editor.exportFormats()
  await vi.waitFor(() => expect(agentRequests()).toHaveLength(1))
  const list = agentRequests()[0]!
  expect(list).toMatchObject({ method: 'exportFormats', args: {} })
  port.postMessage({
    type: 'agent-response',
    sessionId: initialize.agentSessionId,
    requestId: list.requestId,
    reply: { ok: true, value: [{ id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' }] },
  })
  expect((await listing).map((format) => format.id)).toEqual(['pdf'])
  const exporting = editor.exportAs('xlsx').catch((error: unknown) => error)
  await vi.waitFor(() => expect(agentRequests()).toHaveLength(2))
  port.postMessage({
    type: 'agent-response',
    sessionId: initialize.agentSessionId,
    requestId: agentRequests()[1]!.requestId,
    reply: { ok: false, code: 'stale', message: 'Still opening.' },
  })
  await vi.waitFor(() => expect(agentRequests()).toHaveLength(3))
  port.postMessage({
    type: 'agent-response',
    sessionId: initialize.agentSessionId,
    requestId: agentRequests()[2]!.requestId,
    reply: { ok: false, code: 'unsupported', message: 'This editor cannot do that yet.' },
  })
  expect(await exporting).toMatchObject({ reason: 'unsupported' })

  await editor.dispose()
  // gone when dispose settles
  expect(document.querySelector('iframe')).toBeNull()
  await vi.waitFor(() => expect(received.some((message) => message.type === 'dispose')).toBe(true))
})

it("a hidden frame's native spreadsheet engines end with it", async () => {
  ended.length = 0
  const opening = openHidden(source('Data.xlsx'), 'sheets', { lang: 'en', retryMs: 5 })
  const frame = await vi.waitFor(() => {
    const found = document.querySelector('iframe')
    if (!found) throw new Error('no frame yet')
    return found
  })
  const post = vi.fn()
  Object.defineProperty(frame.contentWindow!, 'postMessage', { value: post, configurable: true })
  window.dispatchEvent(
    new MessageEvent('message', {
      origin: location.origin,
      source: frame.contentWindow,
      data: { type: 'ready' },
    }),
  )
  await vi.waitFor(() => expect(post).toHaveBeenCalled())
  const port = (post.mock.calls[0]![2] as MessagePort[])[0]!
  // the editor starts an engine, then never gets to dispose it
  pageSheetsEngines(frame.contentWindow!).add('engine-h')
  port.postMessage({ type: 'mounted' })
  const editor = await opening
  await editor.dispose()
  expect(ended).toEqual([['engine-h']])
})

it('a save that stops reporting progress times out and an abort rejects at once', async () => {
  let mounted: EditorHandle['save'] = async () => out('x')
  const abort = new AbortController()
  const editor = await openHidden(source('a.wav'), 'audio', {
    lang: 'en',
    idleMs: 30,
    signal: abort.signal,
    pageEditor: async () => ({
      mountEditor: async () => ({ save: (options) => mounted(options), dispose() {} }),
    }),
  })
  mounted = () => new Promise(() => {})
  await expect(editor.save('mp3')).rejects.toMatchObject({ reason: 'timeout' })
  const pending = editor.save('mp3')
  abort.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(document.querySelector('.hidden-editor')).toBeNull()
})

it("a hidden workbook's PDF is of all its visible sheets, for Combine and Batch convert alike", async () => {
  const exportAs = vi.fn(async () => out('book.pdf'))
  const handle = {
    save: async () => out('x'),
    exportFormats: () =>
      ['pdf', 'csv'].map((id) => ({ id, extensions: [id], mimeType: 'text/plain' })),
    exportAs,
    dispose() {},
  } satisfies EditorHandle
  const pageEditor = async () => ({ mountEditor: async () => handle })
  const editor = await openHidden(source('book.xlsx'), 'sheets', { lang: 'en', pageEditor })
  await editor.exportAs('pdf')
  await editor.exportAs('csv')
  expect(exportAs.mock.calls).toEqual([
    ['pdf', expect.objectContaining({ settings: { workbook: true } })],
    ['csv', expect.not.objectContaining({ settings: expect.anything() })],
  ])
  await editor.dispose()
})

it('exportAs passes settings to the editor', async () => {
  const exportAs = vi.fn(
    async (
      _format: string,
      options?: { onProgress?(p: { done?: number; total?: number }): void },
    ) => {
      options?.onProgress?.({ done: 3, total: 4 })
      return out('deck.gif')
    },
  )
  const editor = await openHidden(source('deck.glad'), 'design', {
    lang: 'en',
    pageEditor: async () => ({
      mountEditor: async () =>
        ({
          save: async () => out('x'),
          exportFormats: () => [{ id: 'gif', extensions: ['gif'], mimeType: 'image/gif' }],
          exportAs,
          dispose() {},
        }) satisfies EditorHandle,
    }),
  })
  const progress = vi.fn()
  expect((await editor.exportAs('gif', progress, { width: 360, fps: 10 })).name).toBe('deck.gif')
  expect(exportAs).toHaveBeenCalledWith(
    'gif',
    expect.objectContaining({ settings: { width: 360, fps: 10 } }),
  )
  expect(progress).toHaveBeenCalledWith(3, 4)
  await editor.dispose()
})

it('Cancel after page two stops the PDF PNG export without a file', async () => {
  const cancel = new AbortController()
  const dispose = vi.fn()
  const editor = await openHidden(source('book.pdf'), 'pdf', {
    lang: 'en',
    signal: cancel.signal,
    pageEditor: async () => ({
      mountEditor: async () =>
        ({
          save: async () => out('x'),
          exportFormats: () => [{ id: 'png', extensions: ['png'], mimeType: 'image/png' }],
          async exportAs(_, options) {
            options?.onProgress?.({ done: 1, total: 3 })
            options?.onProgress?.({ done: 2, total: 3 })
            return out('book-png.zip')
          },
          dispose,
        }) satisfies EditorHandle,
    }),
  })
  await expect(
    editor.exportAs('png', (done) => {
      if (done === 2) cancel.abort()
    }),
  ).rejects.toMatchObject({ name: 'AbortError' })
  expect(dispose).toHaveBeenCalledOnce()
})
