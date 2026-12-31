// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// Google Drive in the shell (docs/spec/cloud-storage.md, 6): the shell, the platform, the helper
// page and the Drive client as they are; Google's sign-in and Picker, the editor and the window
// are played, and Drive is a server of our own on this machine.
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { BroadcastChannel as NodeChannel } from 'node:worker_threads'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OfficeFile, Platform } from '@gladoffice/platform'
import { fakeDrive, type FakeDrive } from '../../../packages/cloud-storage/tests/fake-drive'
import { MemoryStorage } from '../../../packages/platform/tests/memory-storage'
import { cloudChannel } from '../src/cloud/channel'
import { SCOPE, helperStep, type HelperConfig } from '../src/cloud/pages/helper'

const f = vi.hoisted(() => ({
  notify: vi.fn<(message: string | (() => string), ...rest: unknown[]) => void>(),
  platform: {} as Record<string, unknown>,
  record: vi.fn(async (..._: unknown[]) => {}),
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify, dismiss: vi.fn() }))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {}, settingsClosed: vi.fn() }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))
vi.mock('../src/versions/store', () => ({ versionStore: () => ({ record: f.record }) }))

type Shell = typeof import('../src/lib/workspace.svelte')
type Tab = import('../src/lib/workspace.svelte').Tab

const HELPER = 'https://drive.example.test/'
const config: HelperConfig = {
  client: '42-abc',
  key: 'key',
  project: '42',
  own: HELPER,
  back: `${location.origin}/cloud-return.html`,
  signIn: 'https://google.example.test/auth',
  picker: '',
}
const bytesOf = (value: string) => new Uint8Array(new TextEncoder().encode(value))
const textOf = (file: OfficeFile | undefined) => file && new TextDecoder().decode(file.bytes)
const said = () =>
  f.notify.mock.calls.map(([message]) => (typeof message === 'string' ? message : message()))

let drive: FakeDrive
let storage: MemoryStorage
let shell: Shell
let state: typeof import('../src/lib/workspace/state.svelte') | undefined
let cloud: typeof import('../src/cloud/shell')
let dialogs: typeof import('../src/lib/dialogs.svelte').dialogs
let files: Platform['files']
/** what the person does in the Google window: undefined closes the Picker */
let picks: string[] | undefined
/** a window that never comes back */
let abandoned: boolean
let opened: string[]
/** the token Google gives next */
let token: string
let lastAnswer: Record<string, string>
/** the sign-ins the desktop app asked for */
let challenges: string[]
/** the desktop system's keychain */
let keychain: Map<string, string>

/** the window at the helper, at Google and back, as the browser takes it */
async function googleWindow(address: string) {
  opened.push(address)
  if (abandoned) return
  const items = new Map<string, string>()
  const session = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
  const step = (url: string) =>
    helperStep(config, new URL(url).hash.slice(1), session, async () => picks)
  const google = new URL((await step(address))!)
  const { state, scope } = Object.fromEntries(google.searchParams)
  const answer = new URLSearchParams({
    access_token: token,
    expires_in: '3600',
    state: state!,
    scope: scope!,
  })
  const back = new URL((await step(`${HELPER}#${answer}`))!)
  expect(back.href.startsWith(`${config.back}#`)).toBe(true)
  lastAnswer = Object.fromEntries(new URLSearchParams(back.hash.slice(1)))
  post(lastAnswer.nonce!, lastAnswer)
}
/** a message of another page on this origin */
function post(nonce: string, message: unknown) {
  const channel = new NodeChannel(cloudChannel(nonce))
  channel.postMessage(message)
  channel.close()
}

class DriveWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null
  terminate() {}
  postMessage(message: unknown) {
    void import('../src/cloud/drive-job').then(async ({ runDriveJob }) => {
      const data = await runDriveJob(structuredClone(message) as never)
      this.onmessage?.({ data })
    })
  }
}

/** the app started afresh on the same browser storage */
async function start(desktop = false) {
  for (const tab of shell?.workspace.tabs ?? []) {
    tab.closed = true
    clearTimeout(tab.autosaveTimer)
  }
  // the session the app before would store in a moment, over the new one's: stored now
  state?.scheduleSession(true)
  await vi.dynamicImportSettled()
  vi.resetModules()
  vi.stubGlobal('__GLADOFFICE_CLOUD_STORAGE__', {
    api: drive.url,
    ...(desktop
      ? { desktop: { client: 'desk', secret: 'public', tokens: `${drive.url}/token` } }
      : { site: { app: location.origin, helper: HELPER } }),
  })
  // mocked anew, so that every module of this start knows one PlatformError
  vi.doMock('@gladoffice/platform', async (original) => ({
    ...(await original<object>()),
    platform: f.platform,
  }))
  vi.doMock('@gladoffice/cloud-storage/google-drive', async (original) => {
    const real = await original<typeof import('@gladoffice/cloud-storage/google-drive')>()
    return {
      googleDrive: (options: Parameters<typeof real.googleDrive>[0]) =>
        real.googleDrive({ ...options, wait: async () => {} }),
    }
  })
  const { createPlatform } = await import('@gladoffice/platform/platform')
  const { cloudRecords, setCloudHost } = await import('@gladoffice/platform/cloud-handle')
  const platform = createPlatform({
    storage: cloudRecords(storage),
    pickers: () => ({ showSaveFilePicker: async () => Promise.reject(new Error('unused')) }),
  })
  for (const key of Object.keys(f.platform)) delete f.platform[key]
  Object.assign(f.platform, platform)
  if (desktop)
    Object.assign(f.platform, {
      keychain: {
        get: async (name: string) => keychain.get(name),
        set: async (name: string, secret: string) => void keychain.set(name, secret),
        delete: async (name: string) => void keychain.delete(name),
      },
      // the app sends it (packages/platform/tests/desktop-ai.test.ts)
      network: { fetch: (...sent: Parameters<typeof fetch>) => fetch(...sent) },
    })
  files = platform.files
  shell = await import('../src/lib/workspace.svelte')
  state = await import('../src/lib/workspace/state.svelte')
  cloud = await import('../src/cloud/shell')
  setCloudHost(await import('../src/cloud/host'))
  ;({ dialogs } = await import('../src/lib/dialogs.svelte'))
}

/** the dialog shown now, once it is the one that says `text` */
async function asked(text: string) {
  await vi.waitFor(() => expect(dialogs.confirm?.message).toContain(text))
  return dialogs.confirm!
}
/** the dialog's other button, as its component presses it */
function pressOther() {
  const { other, answer } = dialogs.confirm!
  other!.pick()
  answer(false)
}

async function openReport(): Promise<Tab> {
  picks = ['f1']
  await cloud.openFromCloud()
  // what went wrong, if anything did
  expect(said()).toEqual([])
  return shell.workspace.tabs[0]!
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

beforeEach(async () => {
  vi.clearAllMocks()
  drive = await fakeDrive()
  drive.put('f1', 'monday')
  storage = new MemoryStorage()
  picks = undefined
  abandoned = false
  opened = []
  keychain = new Map()
  token = 'token-1'
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
  // jsdom's own are not what fetch and the readers take
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('Worker', DriveWorker)
  vi.stubGlobal('BroadcastChannel', NodeChannel)
  vi.stubGlobal('open', (address: string) => void googleWindow(address))
  await start()
}, 60_000)
afterEach(async () => {
  for (const tab of shell.workspace.tabs) {
    tab.closed = true
    clearTimeout(tab.autosaveTimer)
  }
  vi.unstubAllGlobals()
  await drive.close()
})

it('opens through the helper, saves back, and is saved only once Drive confirmed', async () => {
  const tab = await openReport()
  expect(textOf(tab.file)).toBe('monday')
  expect(tab.title).toBe('report.txt')
  expect(dialogs.confirm).toBeUndefined()
  await edit(tab, 'tuesday')
  let duringUpload: boolean | undefined
  drive.before(() => void (duringUpload = tab.dirty))
  expect(await shell.saveTab(tab)).toBe(true)
  expect(duringUpload).toBe(true)
  expect(drive.text('f1')).toBe('tuesday')
  expect(tab.dirty).toBe(false)
  // the next save replaces what this one wrote, and asks nothing
  await edit(tab, 'tuesday')
  expect(await shell.saveTab(tab)).toBe(true)
  expect(opened).toHaveLength(1)
})

it('a cut upload leaves the tab unsaved, its recovery copy kept, and says so', async () => {
  const tab = await openReport()
  await edit(tab, 'tuesday')
  drive.fail(/^PATCH/, 'cut', 4)
  expect(await shell.saveTab(tab)).toBe(false)
  expect(tab.dirty).toBe(true)
  expect(drive.text('f1')).toBe('monday')
  expect(said().join()).toContain('cannot be reached')
  expect(said().join()).toContain('kept on this device')
  const autosaves = (f.platform as unknown as Platform).autosave
  await vi.waitFor(async () => expect(textOf(await autosaves.get(tab.file!.id))).toBe('tuesday'))
  // Try again
  const [again] = f.notify.mock.calls.at(-1)![2] as { run(): void }[]
  again!.run()
  await vi.waitFor(() => expect(tab.dirty).toBe(false))
  expect(drive.text('f1')).toBe('tuesday')
})

it('an edit made while the save runs stays unsaved', async () => {
  const tab = await openReport()
  await edit(tab, 'tuesday')
  drive.before(() => {
    tab.editRev++
    tab.dirty = true
  })
  expect(await shell.saveTab(tab)).toBe(true)
  expect(tab.dirty).toBe(true)
})

it('a file changed in Drive asks; Cancel, a copy and Replace do what they say', async () => {
  const tab = await openReport()
  await edit(tab, 'mine')
  drive.put('f1', 'theirs')
  let saving = shell.saveTab(tab)
  ;(await asked('was changed in Google Drive')).answer(false)
  expect(await saving).toBe(false)
  expect(drive.text('f1')).toBe('theirs')
  expect(tab.dirty).toBe(true)

  saving = shell.saveTab(tab)
  await asked('was changed in Google Drive')
  pressOther()
  expect(await saving).toBe(true)
  expect(drive.text('f1')).toBe('mine')
  // the version history keeps what was replaced
  await vi.waitFor(() => expect(f.record).toHaveBeenCalled())
  expect(textOf((await f.record.mock.calls.at(-1)![1]) as OfficeFile)).toBe('theirs')

  drive.put('f1', 'theirs again')
  tab.dirty = true
  saving = shell.saveTab(tab)
  ;(await asked('was changed in Google Drive')).answer(true)
  ;(await asked('Where in Google Drive')).answer(true)
  expect(await saving).toBe(true)
  expect(drive.text('f1')).toBe('theirs again')
  expect(drive.text('made-1')).toBe('mine')
  // the tab has the copy now
  await edit(tab, 'mine')
  expect(await shell.saveTab(tab)).toBe(true)
  expect(drive.text('f1')).toBe('theirs again')
})

it('a file opened again while its tab has edits still asks before it is replaced', async () => {
  const tab = await openReport()
  await edit(tab, 'mine')
  drive.put('f1', 'theirs')
  await cloud.openFromCloud()
  expect(shell.workspace.tabs).toEqual([tab])
  expect(tab.dirty).toBe(true)
  const saving = shell.saveTab(tab)
  ;(await asked('was changed in Google Drive')).answer(false)
  expect(await saving).toBe(false)
  expect(drive.text('f1')).toBe('theirs')
})

it('two files with the same content are two tabs', async () => {
  drive.put('f2', 'monday')
  picks = ['f1', 'f2']
  await cloud.openFromCloud()
  expect(shell.workspace.tabs).toHaveLength(2)
})

it('Save to Google Drive makes a file in the chosen folder, which the tab then has', async () => {
  const tab = shell.createTab('code')
  await edit(tab, 'new')
  picks = ['work']
  const saving = cloud.saveToCloud(tab)
  await asked('Where in Google Drive')
  pressOther()
  await saving
  expect(said().join()).not.toContain('could not')
  expect(drive.files.get('made-1')).toMatchObject({ parents: ['work'], name: tab.title })
  expect(tab.dirty).toBe(false)
  await edit(tab, 'new')
  expect(await shell.saveTab(tab)).toBe(true)
  expect(drive.files.size).toBe(2)
})

it('a new file is made once, through a new sign-in and Try again', async () => {
  const tab = shell.createTab('code')
  await edit(tab, 'new')
  // made, but the answer is lost and the token ends before the next look
  drive.fail(/^POST/, 'lost')
  drive.before(() => {
    drive.fail(/^GET/, { status: 401 })
    drive.before()
  })
  let saving = cloud.saveToCloud(tab)
  ;(await asked('Where in Google Drive')).answer(true)
  await saving
  expect(tab.dirty).toBe(false)
  expect([...drive.files.keys()]).toEqual(['f1', 'made-1'])

  const other = shell.createTab('code')
  await edit(other, 'other')
  drive.fail(/^POST/, 'lost')
  drive.before(() => {
    drive.fail(/^GET/, 'cut')
    drive.before()
  })
  saving = cloud.saveToCloud(other)
  ;(await asked('Where in Google Drive')).answer(true)
  await saving
  expect(other.dirty).toBe(true)
  const [again] = f.notify.mock.calls.at(-1)![2] as { run(): void }[]
  again!.run()
  await vi.waitFor(() => expect(other.dirty).toBe(false))
  expect([...drive.files.keys()]).toEqual(['f1', 'made-1', 'made-2'])
})

it('a type kept as a folder is not offered for Google Drive', async () => {
  const tab = shell.createTab('code')
  await edit(tab, 'new')
  const type = { label: '', mimeType: 'text/plain', extensions: ['.txt'] }
  tab.saveFormats = [
    { ...type, id: 'folder', folder: true },
    { ...type, id: 'text' },
    { ...type, id: 'md', extensions: ['.md'] },
  ] as never
  const saving = cloud.saveToCloud(tab)
  ;(await asked('Where in Google Drive')).answer(true)
  await vi.waitFor(() => expect(dialogs.saveFormat).toBeDefined())
  expect(dialogs.saveFormat!.formats.map(({ id }) => id)).toEqual(['text', 'md'])
  dialogs.saveFormat!.answer(undefined)
  await saving
})

it('a sign-in that ran out opens the window once and the save goes on', async () => {
  const tab = await openReport()
  await edit(tab, 'tuesday')
  drive.tokens.clear()
  drive.tokens.add('token-2')
  token = 'token-2'
  // the last click is long past: the browser would block a window
  vi.stubGlobal(
    'navigator',
    Object.create(navigator, { userActivation: { value: { isActive: false } } }),
  )
  const saving = shell.saveTab(tab)
  const goOn = await asked('window of its own')
  expect(opened).toHaveLength(1)
  goOn.answer(true)
  expect(await saving).toBe(true)
  expect(opened).toHaveLength(2)
  expect(drive.text('f1')).toBe('tuesday')

  // still refused after a new sign-in: said, not asked for ever
  drive.tokens.clear()
  tab.dirty = true
  const refused = shell.saveTab(tab)
  ;(await asked('window of its own')).answer(true)
  expect(await refused).toBe(false)
  expect(opened).toHaveLength(3)
  expect(said().join()).toContain('did not accept the sign-in')
})

it('a sign-in given up leaves the tab unsaved and says nothing', async () => {
  const tab = await openReport()
  await edit(tab, 'tuesday')
  drive.tokens.clear()
  abandoned = true
  const saving = shell.saveTab(tab)
  ;(await asked('Go on in the Google window')).answer(true)
  await vi.waitFor(() => expect(opened).toHaveLength(3))
  ;(await asked('Go on in the Google window')).answer(false)
  expect(await saving).toBe(false)
  expect(tab.dirty).toBe(true)
  expect(f.notify).not.toHaveBeenCalled()
})

it('a restored tab asks nothing of Google, and its save still compares', async () => {
  let tab = await openReport()
  const { id, kind, title } = tab
  const session = { tabs: [{ id, kind, fileId: tab.file!.id, title, dirty: false }], active: id }
  drive.put('f1', 'theirs')
  const before = drive.log.length
  await start()
  await (f.platform as unknown as Platform).settings.set('shell.session', session)
  await shell.restoreSession('home')
  tab = shell.workspace.tabs[0]!
  expect(textOf(tab.file)).toBe('monday')
  await edit(tab, 'mine')
  await shell.autosave(tab)
  await shell.refreshRecent()
  expect(drive.log).toHaveLength(before)
  expect(opened).toHaveLength(1)
  const saving = shell.saveTab(tab)
  ;(await asked('was changed in Google Drive')).answer(false)
  expect(await saving).toBe(false)
  expect(drive.text('f1')).toBe('theirs')
})

it('a recent file opens as Drive has it now, or its copy when Drive cannot be reached', async () => {
  const { id } = (await openReport()).file!
  drive.put('f1', 'theirs')
  await start()
  await shell.openRecent({ id, name: 'report.txt' })
  expect(shell.workspace.tabs.map((tab) => textOf(tab.file))).toEqual(['theirs'])
  drive.put('f1', 'later')
  await start()
  f.notify.mockClear()
  drive.fail(/^GET/, 'cut', 9)
  await shell.openRecent({ id, name: 'report.txt' })
  expect(shell.workspace.tabs.map((tab) => textOf(tab.file))).toEqual(['theirs'])
  expect(said()).toHaveLength(1)
})

it('a foreign message, a wrong nonce and a second answer change nothing', async () => {
  abandoned = true
  const opening = cloud.openFromCloud()
  await asked('Go on in the Google window')
  const nonce = new URLSearchParams(new URL(opened[0]!).hash.slice(1)).get('nonce')!
  for (const message of [null, 'token', {}, { nonce }, { nonce: 'other', token: 'x', ids: 'f1' }])
    post(nonce, message)
  post('other', { nonce, token: 'x', ids: 'f1' })
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(dialogs.confirm).toBeDefined()
  expect(shell.workspace.tabs).toEqual([])
  // the answer, and another right behind it with another token and file
  drive.put('f2', 'not picked')
  post(nonce, { nonce, token: 'token-1', expires: '3600', ids: 'f1' })
  post(nonce, { nonce, token: 'stolen', expires: '3600', ids: 'f2' })
  await opening
  expect(shell.workspace.tabs.map((tab) => tab.title)).toEqual(['report.txt'])
  const tab = shell.workspace.tabs[0]!
  await edit(tab, 'mine')
  expect(await shell.saveTab(tab)).toBe(true)
  expect(opened).toHaveLength(1)
})

it('the File menu offers it, and its rows ask the shell', async () => {
  const tab = await openReport()
  expect(shell.fileMenuState(tab)).toMatchObject({
    cloud: { open: 'Open from Google Drive…', save: 'Save to Google Drive…' },
  })
  state!.startWorkspace()
  picks = []
  window.dispatchEvent(new CustomEvent('gladoffice-open-from-cloud-request'))
  await vi.waitFor(() => expect(opened).toHaveLength(2))
  window.dispatchEvent(new CustomEvent('gladoffice-save-to-cloud-request'))
  ;(await asked('Where in Google Drive')).answer(false)
})

it('an AI neither saves a Drive tab nor reads Drive', async () => {
  const tab = await openReport()
  await edit(tab, 'mine')
  const before = drive.log.length
  f.notify.mockClear()
  const onError = vi.fn()
  expect(await shell.saveTab(tab, false, { agent: true, onError })).toBe(false)
  expect(String(onError.mock.calls[0]![0])).toContain('ask the user to save it')
  expect(f.notify).not.toHaveBeenCalled()
  drive.put('f1', 'theirs')
  expect(textOf(await files.get(tab.file!.id, { ask: true, agent: true }))).toBe('monday')
  expect(drive.log).toHaveLength(before)
})

it('no token is stored, logged or shown', async () => {
  token = 'token-1'
  const logs = ['log', 'warn', 'error', 'info', 'debug'].map((name) =>
    vi.spyOn(console, name as 'log'),
  )
  const tab = await openReport()
  await edit(tab, 'tuesday')
  await shell.saveTab(tab)
  drive.fail(/^PATCH/, { status: 403, reason: 'storageQuotaExceeded' })
  tab.dirty = true
  await edit(tab, 'wednesday')
  // the editor's content is the first one: Drive holds it, so a change there is needed to send
  drive.put('f1', 'monday')
  const saving = shell.saveTab(tab)
  await asked('was changed in Google Drive')
  pressOther()
  expect(await saving).toBe(false)
  expect(said().join()).toContain('no room left')
  const kept = await Promise.all(
    (['files', 'handles', 'autosaves', 'settings'] as const).map((name) => storage.all(name)),
  )
  const seen = [
    JSON.stringify(kept),
    JSON.stringify(logs.map((log) => log.mock.calls)),
    said().join(),
    drive.log.join(),
    opened.join(),
    JSON.stringify(Object.entries(localStorage)),
  ].join()
  expect(seen).toContain('report.txt')
  expect(seen).not.toContain('token-1')
  vi.restoreAllMocks()
})

it('the helper drops an answer with a wrong state and asks for the one scope only', async () => {
  const items = new Map<string, string>()
  const session = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
  const step = (fragment: string) => helperStep(config, fragment, session, async () => ['f1'])
  // no trip under way
  expect(await step('access_token=x&state=undefined&scope=' + SCOPE)).toBeUndefined()
  const google = new URL((await step('do=open&nonce=n&back=https://evil.test/'))!)
  expect(google.searchParams.get('scope')).toBe(SCOPE)
  expect(google.searchParams.get('redirect_uri')).toBe(HELPER)
  expect(await step('access_token=x&state=other&scope=' + SCOPE)).toBeUndefined()
  // and the trip is over: the right state comes too late
  const state = google.searchParams.get('state')!
  expect(await step(`access_token=x&state=${state}&scope=${SCOPE}`)).toBeUndefined()
  const next = new URL((await step('do=open&nonce=n&back=https://evil.test/'))!)
  const right = `access_token=x&expires_in=9&state=${next.searchParams.get('state')}`
  expect(await step(`${right}&scope=email ${SCOPE}`)).toBe(
    `${config.back}#nonce=n&token=x&expires=9&ids=f1`,
  )
  // the one thing asked for, unticked
  const third = new URL((await step('do=sign-in&nonce=n'))!)
  expect(await step(`access_token=x&state=${third.searchParams.get('state')}&scope=email`)).toBe(
    `${config.back}#nonce=n&error=access_denied`,
  )
  expect(await step('do=delete&nonce=n')).toBeUndefined()
})

/** the desktop app's main process: Google in the system's browser, with what the person does there */
function desktopApp() {
  const ended = vi.fn()
  challenges = []
  vi.stubGlobal('gladofficeDesktop', {
    on: () => () => {},
    async invoke(command: string, args?: Record<string, string>) {
      if (command === 'cloud_sign_in_cancel') return void ended(args!.challenge)
      expect(command).toBe('cloud_sign_in')
      opened.push(args!.wish!)
      challenges.push(args!.challenge!)
      expect(args!.client).toBe('desk')
      if (abandoned) return new Promise(() => {})
      const code = `c${opened.length}`
      drive.codes.set(code, args!.challenge!)
      return { code, redirect: 'http://127.0.0.1:5/', ids: picks ?? [] }
    },
  })
  return ended
}

it('the desktop app signs in once in the browser, and after a restart not at all', async () => {
  const ended = desktopApp()
  await start(true)
  const tab = await openReport()
  expect(textOf(tab.file)).toBe('monday')
  expect(dialogs.confirm).toBeUndefined()
  expect(ended).toHaveBeenCalledExactlyOnceWith(challenges[0])
  await edit(tab, 'tuesday')
  expect(await shell.saveTab(tab)).toBe(true)
  expect(drive.text('f1')).toBe('tuesday')
  expect([...keychain]).toEqual([['google-drive-sign-in', 'refresh-c1']])
  const { id } = tab.file!

  await start(true)
  drive.put('f1', 'theirs')
  await shell.openRecent({ id, name: 'report.txt' })
  expect(shell.workspace.tabs.map((one) => textOf(one.file))).toEqual(['theirs'])
  expect(opened).toEqual(['open'])

  // a token that ended before its time is renewed, and the save goes on
  const again = shell.workspace.tabs[0]!
  await edit(again, 'mine')
  drive.tokens.clear()
  expect(await shell.saveTab(again)).toBe(true)
  expect(drive.text('f1')).toBe('mine')
  expect(opened).toEqual(['open'])
  // only the keychain has the refresh token
  const stores = (['files', 'handles', 'autosaves', 'settings'] as const).map((name) =>
    storage.all(name),
  )
  const kept = JSON.stringify([await Promise.all(stores), Object.entries(localStorage), drive.log])
  expect(kept).toContain('report.txt')
  expect(kept).not.toMatch(/refresh-|renewed-/)
}, 60_000)

it('an access taken back at Google is forgotten and asked for again', async () => {
  desktopApp()
  keychain.set('google-drive-sign-in', 'refresh-old')
  await start(true)
  const tab = shell.createTab('code')
  await edit(tab, 'new')
  const saving = cloud.saveToCloud(tab)
  ;(await asked('Where in Google Drive')).answer(true)
  await saving
  expect(opened).toEqual(['sign-in'])
  expect(tab.dirty).toBe(false)
  expect(keychain.get('google-drive-sign-in')).toBe('refresh-c1')
}, 60_000)

it('the desktop app says nothing when the browser is left, and keeps the sign-in offline', async () => {
  const ended = desktopApp()
  await start(true)
  abandoned = true
  const opening = cloud.openFromCloud()
  ;(await asked('Go on in your browser')).answer(true)
  await vi.waitFor(() => expect(opened).toHaveLength(2))
  ;(await asked('Go on in your browser')).answer(false)
  await opening
  expect(ended).toHaveBeenCalledTimes(1)
  // Google's picker closed without a file
  abandoned = false
  picks = []
  await cloud.openFromCloud()
  expect(shell.workspace.tabs).toEqual([])
  expect(said()).toEqual([])

  const refresh = keychain.get('google-drive-sign-in')
  expect(refresh).toBeDefined()
  await start(true)
  const tab = shell.createTab('code')
  await edit(tab, 'new')
  drive.fail(/token/, 'cut')
  const saving = cloud.saveToCloud(tab)
  ;(await asked('Where in Google Drive')).answer(true)
  await saving
  expect(said().join()).toContain('cannot be reached')
  expect(keychain.get('google-drive-sign-in')).toBe(refresh)
}, 60_000)
