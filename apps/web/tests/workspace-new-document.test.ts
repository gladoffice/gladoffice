// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A new document typed in and lost with the page (docs/spec/quality.md, Recovery copies): its
// first copy comes soon, and without one the document is named, never silently missing.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext, EditorKind, OfficeFile, Platform } from '@gladoffice/platform'
import { MemoryStorage } from './platform-storage'

const f = vi.hoisted(() => ({ platform: undefined as unknown, notify: vi.fn() }))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  get platform() {
    return f.platform
  },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: { names?: string }) => (params?.names ? `${key} ${params.names}` : key),
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

type Shell = typeof import('../src/lib/workspace.svelte')
let storage: MemoryStorage
let platform: Platform
let shell: Shell

const said = () => f.notify.mock.calls.map(([message]) => (message as () => string)())
const step = (ms: number) => vi.advanceTimersByTimeAsync(ms)
/** what the stored recovery copies hold */
const copies = async () =>
  (await platform.autosave.list()).map(({ bytes }) => new TextDecoder().decode(bytes))

async function start(): Promise<void> {
  vi.clearAllTimers()
  vi.resetModules()
  shell = await import('../src/lib/workspace.svelte')
  shell.startWorkspace()
  const restoring = shell.restoreSession('home')
  await step(100)
  await restoring
}
/** The page is gone with no last word, and the app starts again. */
async function crash(): Promise<void> {
  // the old page's late answers find closed tabs
  for (const tab of shell.workspace.tabs) tab.closed = true
  f.notify.mockClear()
  await start()
}
/** A new document; `made` answers each capture, `began` tells when each was asked for. */
async function newDocument(
  kind: EditorKind,
  made: (text: string) => Promise<string>,
  opened?: OfficeFile,
) {
  const tab = shell.createTab(kind, opened)
  const began: number[] = []
  let context!: EditorContext
  let text = ''
  await shell.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, given: EditorContext) => {
      context = given
      return {
        save: async (): Promise<OfficeFile> => {
          began.push(Date.now())
          return {
            id: `file-${kind}`,
            name: `Untitled ${kind}`,
            bytes: Uint8Array.from(new TextEncoder().encode(await made(text))),
            mimeType: 'application/octet-stream',
            lastModified: 1,
          }
        },
        dispose: vi.fn(),
      }
    },
  }))
  const edit = (value: string) => {
    text = value
    context.onDirty(true)
  }
  return { tab, began, edit }
}
const atOnce = async (text: string) => text
const never = () => new Promise<string>(() => {})

beforeEach(async () => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
  const { createPlatform } = await import('@gladoffice/platform/platform')
  storage = new MemoryStorage()
  platform = createPlatform({ storage, pickers: () => ({}) })
  f.platform = platform
  await start()
})
afterEach(() => {
  shell.workspace.tabs = []
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('new documents edited one after another each have a copy within 4 seconds, while the typing goes on', async () => {
  for (const kind of ['docs', 'image', 'audio'] as const) {
    const { edit } = await newDocument(kind, atOnce)
    edit(`${kind} words`)
    await step(1000)
  }
  const last = await newDocument('code', atOnce)
  for (const word of ['a', 'b', 'c']) {
    last.edit(word)
    await step(1000)
  }
  expect((await copies()).filter(Boolean)).toEqual(
    expect.arrayContaining(['docs words', 'image words', 'audio words']),
  )
})

it('a new document whose copy was not ready comes back after a crash as an empty tab of its name, and is named', async () => {
  const kept = await newDocument('docs', atOnce)
  kept.edit('kept')
  await step(5000)
  const lost = await newDocument('image', never)
  lost.edit('lost')
  await step(5000)
  const { id, title } = lost.tab
  await crash()
  expect(shell.workspace.tabs.map((tab) => tab.docId)).toEqual(['file-docs', undefined])
  const back = shell.workspace.tabs[1]!
  expect([back.id, back.kind, back.title, back.dirty]).toEqual([id, 'image', title, false])
  expect(said()).toEqual([`restored openedWithoutChanges ${title}`])
})

it('a new document whose only copy is older than its first edit is named too', async () => {
  let slow = false
  const { edit, began } = await newDocument('docs', (text) => (slow ? never() : atOnce(text)))
  await step(5000)
  expect(began).toHaveLength(1)
  slow = true
  edit('lost')
  await step(5000)
  await crash()
  expect(said()).toEqual(['openedWithoutChanges Untitled docs'])
})

it('closing an untouched new document while its first recovery copy is written leaves none', async () => {
  const put = platform.autosave.put.bind(platform.autosave)
  let write!: () => void
  const free = new Promise<void>((resolve) => (write = resolve))
  const writing = vi.spyOn(platform.autosave, 'put').mockImplementation(async (file) => {
    await free
    await put(file)
  })
  const { tab } = await newDocument('docs', atOnce)
  await step(5000)
  expect(writing).toHaveBeenCalledOnce()
  // the tab goes at once, not when the copy is written
  await shell.closeTab(tab)
  expect(shell.workspace.tabs).toEqual([])
  write()
  await writing.mock.results[0]!.value
  await step(1000)
  expect(await copies()).toEqual([])
})

it('an opened file edited and lost before its first copy is named too, and stays as it was', async () => {
  const report: OfficeFile = {
    id: 'report',
    name: 'Report.docx',
    bytes: Uint8Array.from([1]),
    mimeType: 'application/octet-stream',
    lastModified: 1,
  }
  await storage.write([
    { store: 'files', key: 'report', value: { id: 'report', file: report, accessedAt: 1 } },
  ])
  const { edit } = await newDocument('docs', never, report)
  // the session stored as it opened does not know of the edit
  await step(1000)
  edit('lost')
  await step(1000)
  await crash()
  expect(shell.workspace.tabs.map((tab) => tab.file?.bytes)).toEqual([report.bytes])
  expect(said()).toEqual(['openedWithoutChanges Report.docx'])
})

it('typing for a minute into a new document makes four copies: only the first one comes sooner', async () => {
  const { began, edit } = await newDocument('docs', atOnce)
  const from = Date.now()
  for (let second = 0; second < 60; second += 1) {
    edit(`${second}`)
    await step(1000)
  }
  expect(began.map((at) => Math.round((at - from) / 1000))).toEqual([3, 19, 35, 51])
})
