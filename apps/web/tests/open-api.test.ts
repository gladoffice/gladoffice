// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// A website's file in the app and back (docs/spec/open-api.md, 7): the page /open, the shell and
// the platform as they are; the website and the editor are played.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OfficeFile, Platform } from '@gladoffice/platform'
import { MemoryStorage } from '../../../packages/platform/tests/memory-storage'
import { en } from '../src/open-api/locales/en'
import { openPage } from '../src/open-api/page/page'
import { SITE, browserParts, button, sendingSite, type Heard } from './sending-site'

const f = vi.hoisted(() => ({
  notify: vi.fn<(message: string | (() => string), ...rest: unknown[]) => void>(),
  platform: {} as Record<string, unknown>,
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify, dismiss: vi.fn() }))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {}, settingsClosed: vi.fn() }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))
vi.mock('../src/versions/store', () => ({
  versionStore: () => ({ record: vi.fn(async () => {}) }),
}))

type Shell = typeof import('../src/lib/workspace.svelte')
type Tab = import('../src/lib/workspace.svelte').Tab

const bytesOf = (value: string) => new Uint8Array(new TextEncoder().encode(value))
const textOf = (file: OfficeFile | undefined) => file && new TextDecoder().decode(file.bytes)
const said = () =>
  f.notify.mock.calls.map(([message]) => (typeof message === 'string' ? message : message()))

let site: ReturnType<typeof sendingSite>
let browser: ReturnType<typeof browserParts>
let storage: MemoryStorage
let shell: Shell
let state: typeof import('../src/lib/workspace/state.svelte') | undefined
let app: typeof import('../src/open-api/shell')
/** the app's address, once /open opened it */
let opened: string | undefined

/** the app started afresh on the same browser storage */
async function start() {
  for (const tab of shell?.workspace.tabs ?? []) {
    tab.closed = true
    clearTimeout(tab.autosaveTimer)
  }
  state?.scheduleSession(true)
  await vi.dynamicImportSettled()
  vi.resetModules()
  // mocked anew, so that every module of this start knows one PlatformError
  vi.doMock('@gladoffice/platform', async (original) => ({
    ...(await original<object>()),
    platform: f.platform,
  }))
  const { createPlatform } = await import('@gladoffice/platform/platform')
  const { setSiteSend, siteRecords } = await import('../../../packages/platform/src/site-handle')
  const platform = createPlatform({
    storage: siteRecords(storage),
    pickers: () => ({ showSaveFilePicker: async () => Promise.reject(new Error('unused')) }),
  })
  for (const key of Object.keys(f.platform)) delete f.platform[key]
  Object.assign(f.platform, platform)
  shell = await import('../src/lib/workspace.svelte')
  state = await import('../src/lib/workspace/state.svelte')
  app = await import('../src/open-api/shell')
  setSiteSend(app.sendToSite)
}

/** the person types: the editor then holds `content` */
async function edit(tab: Tab, content: string) {
  if (!tab.mounted)
    await shell.mountInPage(tab, document.createElement('div'), async () => ({
      mountEditor: async () => ({
        save: async () => ({
          id: tab.file?.id ?? tab.id,
          name: tab.title,
          mimeType: 'text/plain',
          lastModified: 1,
          bytes: bytesOf(content),
        }),
        dispose() {},
      }),
    }))
  tab.dirty = true
}

/** the site sends report.txt and the person agrees */
async function sendReport(name = 'report.txt'): Promise<Tab> {
  history.replaceState(null, '', `/open#from=${SITE}`)
  openPage({ en })
  site.say({ type: 'open', name, file: new Blob(['monday']) })
  await vi.waitFor(() => expect(button('Open')!.disabled).toBe(false), 3000)
  button('Open')!.click()
  await app.openSent(/[\da-f-]{36}$/.exec(opened!)![0])
  return shell.workspace.tabs[0]!
}
/** what /open posts to the site for a save, once it does */
async function saveAtSite(count = 1): Promise<Heard['message']> {
  const saves = () => site.heard.filter(({ message }) => message.type === 'save')
  await vi.waitFor(() => expect(saves()).toHaveLength(count))
  const { message, target } = saves().at(-1)!
  expect(target).toBe(SITE)
  return message
}

beforeEach(async () => {
  vi.clearAllMocks()
  document.body.replaceChildren()
  site = sendingSite()
  storage = new MemoryStorage()
  opened = undefined
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
  vi.stubGlobal('__OPEN_DOWNLOADS__', false)
  browser = browserParts()
  vi.stubGlobal('open', (address: string) => void (opened = address))
  Object.defineProperty(window, 'opener', { configurable: true, value: site.opener })
  await start()
}, 60_000)
afterEach(() => {
  for (const tab of shell.workspace.tabs) {
    tab.closed = true
    clearTimeout(tab.autosaveTimer)
  }
  browser.closeChannels()
  vi.unstubAllGlobals()
})

it('a sent file opens, and a save is saved only once the site has it', async () => {
  const tab = await sendReport()
  expect(textOf(tab.file)).toBe('monday')
  expect(tab.title).toBe('report.txt')
  expect(said()).toEqual(['Saving report.txt sends it back to files.example.com.'])
  await edit(tab, 'tuesday')
  const saving = shell.saveTab(tab)
  const { id, name, file } = await saveAtSite()
  expect(name).toBe('report.txt')
  expect(await file!.text()).toBe('tuesday')
  // the site is still storing it; another save's answer is not this one's
  site.say({ type: 'saved', id: 'another' })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(tab.dirty).toBe(true)
  site.say({ type: 'saved', id })
  expect(await saving).toBe(true)
  expect(tab.dirty).toBe(false)
})

it('a site that refuses, or a closed page, leaves the tab unsaved and says so', async () => {
  const tab = await sendReport()
  await edit(tab, 'tuesday')
  let saving = shell.saveTab(tab)
  site.say({ type: 'save-failed', id: (await saveAtSite()).id })
  expect(await saving).toBe(false)
  expect(tab.dirty).toBe(true)
  expect(said().at(-1)).toContain('files.example.com did not take the file')
  // Try again, and this time it takes it
  const [again] = f.notify.mock.calls.at(-1)![2] as { run(): void }[]
  again!.run()
  site.say({ type: 'saved', id: (await saveAtSite(2)).id })
  await vi.waitFor(() => expect(tab.dirty).toBe(false))

  tab.dirty = true
  site.opener.closed = true
  expect(await shell.saveTab(tab)).toBe(false)
  expect(said().at(-1)).toContain('is closed')
  site.opener.closed = false
  browser.closePage()
  saving = shell.saveTab(tab)
  expect(await saving).toBe(false)
  expect(said().at(-1)).toContain('is closed')
  expect(tab.dirty).toBe(true)
})

it('a restored session still saves to the site', async () => {
  const { id, kind, title, file } = await sendReport()
  const session = { tabs: [{ id, kind, fileId: file!.id, title, dirty: false }], active: id }
  await start()
  await (f.platform as unknown as Platform).settings.set('shell.session', session)
  await shell.restoreSession('home')
  const [tab] = shell.workspace.tabs
  expect(tab!.title).toBe('report.txt')
  await edit(tab!, 'tuesday')
  const saving = shell.saveTab(tab!)
  site.say({ type: 'saved', id: (await saveAtSite()).id })
  expect(await saving).toBe(true)
})

it('an AI does not send to the site', async () => {
  const tab = await sendReport()
  await edit(tab, 'tuesday')
  const onError = vi.fn()
  expect(await shell.saveTab(tab, false, { agent: true, onError })).toBe(false)
  expect(String(onError.mock.calls[0]![0])).toContain('ask the user to save it')
  expect(site.heard.some(({ message }) => message.type === 'save')).toBe(false)
  expect(tab.dirty).toBe(true)
})

it('only a file that a tab has is said to go back', async () => {
  const goesBack = () => said().some((text) => text.includes('sends it back'))
  // a template opens as a new document, which is not the site's file
  vi.doMock('../src/templates', () => ({
    fromTemplate: async (file: OfficeFile) => ({ ...file, id: 'new', name: 'deck.txt' }),
  }))
  try {
    expect((await sendReport('deck.potx')).title).toBe('deck.txt')
  } finally {
    vi.doUnmock('../src/templates')
  }
  expect(goesBack()).toBe(false)

  // a file that cannot be kept does not open
  document.body.replaceChildren()
  storage.fail = new Error('storage failed')
  await sendReport('second.txt')
  expect(shell.workspace.tabs).toHaveLength(1)
  expect(said().at(-1)).toContain('storage failed')
  expect(goesBack()).toBe(false)
})

it('an address nobody answers opens nothing', async () => {
  vi.useFakeTimers()
  try {
    const opening = app.openSent('00000000-0000-4000-8000-000000000000')
    await vi.advanceTimersByTimeAsync(10_000)
    await opening
  } finally {
    vi.useRealTimers()
  }
  expect(shell.workspace.tabs).toEqual([])
  expect(said()).toEqual([en.sentGone])
})
