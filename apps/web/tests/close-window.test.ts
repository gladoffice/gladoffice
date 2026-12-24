// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The desktop window's close never waits for good on a save (docs/spec/desktop-electron.md,
// A save that never ends), through the real tab close, save and dialogs.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  writes: [] as { name: string; done(file: unknown): void }[],
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    settings: { get: async (_key: string, fallback: unknown) => fallback, set: async () => {} },
    autosave: {
      put: async () => {},
      remove: async () => {},
      get: vi.fn(async (): Promise<unknown> => undefined),
      list: async () => [],
    },
    files: {
      // each write waits until the test ends it, as a stalled disk would
      save: (file: OfficeFile) =>
        new Promise((done) => f.writes.push({ name: file.name, done: () => done(file) })),
      export: vi.fn(),
      recent: async () => [],
      lastSaveResult: vi.fn(),
      get: async () => undefined,
    },
  },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: { name?: string }) => (params?.name ? `${key}: ${params.name}` : key),
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({ prefetchEditor: vi.fn(), downloadEditor: async () => {} }))

let workspace: typeof import('../src/lib/workspace.svelte')
let shown: typeof import('../src/lib/dialogs.svelte').dialogs
let closeUnsavedTabs: () => Promise<boolean>

beforeEach(async () => {
  vi.resetModules()
  f.writes.length = 0
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  workspace = await import('../src/lib/workspace.svelte')
  shown = (await import('../src/lib/dialogs.svelte')).dialogs
  closeUnsavedTabs = (await import('../src/lib/workspace/close-window')).closeUnsavedTabs
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function unsavedTab(name: string) {
  const file: OfficeFile = {
    id: name,
    name,
    bytes: new Uint8Array([1]),
    mimeType: 'text/plain',
    lastModified: 1,
  }
  const tab = workspace.createTab('code', file)
  let context: EditorContext | undefined
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext) => {
      context = ctx
      return { save: async () => ({ ...file, bytes: new Uint8Array([2]) }), dispose: vi.fn() }
    },
  }))
  context!.onDirty(true)
  return tab
}

function closing() {
  const state: { closed?: boolean } = {}
  void closeUnsavedTabs().then((closed) => (state.closed = closed))
  return state
}

const answerClose = (answer: 'save' | 'discard' | 'cancel') => shown.close!.answer(answer)

it('a save that never ends asks before the window closes: Close anyway closes, Cancel keeps it', async () => {
  // Save in the question, a write that never ends: Close anyway, and the next tab still asks
  const first = await unsavedTab('first.txt')
  const second = await unsavedTab('second.txt')
  const result = closing()
  await vi.advanceTimersByTimeAsync(0)
  answerClose('save')
  await vi.advanceTimersByTimeAsync(9_000)
  expect(first.saving).toBe(true)
  expect(shown.confirm).toBeUndefined()
  await vi.advanceTimersByTimeAsync(1_500)
  expect(shown.confirm?.message).toBe('closeWindowSaveStuck: first.txt')
  shown.confirm!.answer(true)
  await vi.advanceTimersByTimeAsync(200)
  expect(shown.close?.name).toBe(second.title)
  answerClose('cancel')
  await vi.advanceTimersByTimeAsync(200)
  expect(result.closed).toBe(false)

  // the first write ends after the user answered: the tab stays, saved
  f.writes[0]!.done(undefined)
  await vi.advanceTimersByTimeAsync(200)
  expect(first.saving).toBe(false)
  expect(workspace.workspace.tabs).toContain(first)

  // a save already running when the close came, whose question the user cancels
  void workspace.saveTab(second)
  const again = closing()
  await vi.advanceTimersByTimeAsync(10_500)
  expect(shown.confirm?.message).toBe('closeWindowSaveStuck: second.txt')
  shown.confirm!.answer(false)
  await vi.advanceTimersByTimeAsync(200)
  expect(again.closed).toBe(false)
  f.writes[1]!.done(undefined)
  await vi.advanceTimersByTimeAsync(200)
  expect(workspace.workspace.tabs).toContain(second)
})

it('a save that ends while the question shows takes it back and the window closes', async () => {
  const tab = await unsavedTab('slow.txt')
  const result = closing()
  await vi.advanceTimersByTimeAsync(0)
  answerClose('save')
  await vi.advanceTimersByTimeAsync(10_500)
  expect(shown.confirm).toBeDefined()
  f.writes[0]!.done(undefined)
  await vi.advanceTimersByTimeAsync(200)
  expect(shown.confirm).toBeUndefined()
  expect(workspace.workspace.tabs).not.toContain(tab)
  expect(result.closed).toBe(true)
})

it('the time counts only while the user is not choosing: a question or a native picker', async () => {
  await unsavedTab('picked.txt')
  const result = closing()
  // the unsaved-changes question stays open a minute
  await vi.advanceTimersByTimeAsync(60_000)
  answerClose('save')
  // a native file picker has the focus a minute while the write waits
  vi.mocked(document.hasFocus).mockReturnValue(false)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(shown.confirm).toBeUndefined()
  vi.mocked(document.hasFocus).mockReturnValue(true)
  await vi.advanceTimersByTimeAsync(9_000)
  expect(shown.confirm).toBeUndefined()
  f.writes[0]!.done(undefined)
  await vi.advanceTimersByTimeAsync(200)
  expect(result.closed).toBe(true)
})

it('a recording under way asks before the page or the window closes', async () => {
  const tab = workspace.createTab('audio')
  let context: EditorContext | undefined
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext) => {
      context = ctx
      return { save: vi.fn(), dispose: vi.fn() }
    },
  }))
  workspace.startWorkspace()
  const leave = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }
  expect(leave()).toBe(false)
  context!.onBusy!('Recording…')
  expect(leave()).toBe(true)
  // the update's Reload says what it would stop
  void workspace.confirmReload()
  expect(shown.confirm?.message).toBe('Recording…')
  shown.confirm!.answer(false)
  await vi.advanceTimersByTimeAsync(200)

  const kept = closing()
  await vi.advanceTimersByTimeAsync(200)
  expect(shown.confirm?.message).toBe('Recording…')
  shown.confirm!.answer(false)
  await vi.advanceTimersByTimeAsync(200)
  expect(kept.closed).toBe(false)
  expect(workspace.workspace.tabs).toContain(tab)

  const closed = closing()
  await vi.advanceTimersByTimeAsync(200)
  shown.confirm!.answer(true)
  await vi.advanceTimersByTimeAsync(200)
  expect(closed.closed).toBe(true)
  expect(leave()).toBe(false)
})
