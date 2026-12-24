// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Opening from Recent files and with a full browser storage (docs/spec/shell.md, Recent files).
import { beforeEach, expect, it, vi } from 'vitest'
import type { OfficeFile, PlatformError, RecentFile } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  autosave: { get: vi.fn(async () => undefined), list: vi.fn(async () => []) },
  files: {
    recent: vi.fn(),
    get: vi.fn(),
    open: vi.fn(),
    fromFile: vi.fn(),
    notKept: vi.fn(),
  },
  notify: vi.fn(),
  dismiss: vi.fn(),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify, dismiss: f.dismiss }))
vi.mock('../src/lib/dialogs.svelte', () => ({ askConfirmAnswer: vi.fn(), askConfirm: vi.fn() }))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

const file = (id: string): OfficeFile => ({
  id,
  name: `${id}.docx`,
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: 'application/docx',
  lastModified: 1,
})
const record = (id: string): RecentFile => {
  const { bytes, ...rest } = file(id)
  return { ...rest, size: bytes.length, accessedAt: 1, head: bytes }
}
const notified = () =>
  f.notify.mock.calls.map(([message]) => (typeof message === 'function' ? message() : message))

let full: PlatformError
let shell: typeof import('../src/lib/workspace.svelte')
const titles = () => shell.workspace.tabs.map((tab) => tab.title)

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  // this test's own module instance, whose class the shell checks
  const { PlatformError } = await import('@gladoffice/platform')
  full = new PlatformError('Full', 'quota-exceeded', 'Keep a copy')
  f.files.recent.mockResolvedValue([record('a'), record('b')])
  f.files.get.mockImplementation(async (id: string) => file(id))
  f.files.notKept.mockReturnValue(undefined)
  shell = await import('../src/lib/workspace.svelte')
}, 30_000)

it('a recent file is read when it is opened, once for a double click', async () => {
  await shell.refreshRecent()
  expect(f.files.get).not.toHaveBeenCalled()
  const [first] = shell.recent.files
  await Promise.all([shell.openRecent(first!), shell.openRecent(first!)])
  expect(f.files.get.mock.calls).toEqual([['a', { ask: true, signal: expect.anything() }]])
  expect(notified()).toEqual([])
  expect(titles()).toEqual(['a.docx'])
})

it('a slow recent file says that it is opening, and can be given up or left to open', async () => {
  vi.useFakeTimers()
  try {
    let answer: (file: OfficeFile) => void = () => {}
    f.files.get.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    const a = { id: 'a', name: 'a.docx' }
    const first = shell.openRecent(a)
    await vi.advanceTimersByTimeAsync(1000)
    expect(notified()).toEqual(['a.docx: statusOpening'])
    // a click while it is read shows the notice again, had it been closed
    await shell.openRecent(a)
    expect(f.files.get).toHaveBeenCalledTimes(1)
    expect(f.notify).toHaveBeenCalledTimes(2)
    f.notify.mock.calls[0]![2].run()
    await first
    expect(f.files.get.mock.calls[0]![1].signal.aborted).toBe(true)
    expect(f.dismiss).toHaveBeenCalledWith('opening:a')
    expect(titles()).toEqual([])
    // a second try; the person goes to another tab meanwhile and stays there
    const second = shell.openRecent(a)
    await vi.advanceTimersByTimeAsync(1000)
    const other = (await shell.openFile(file('b')))!
    answer(file('a'))
    await second
    expect(titles()).toEqual(['b.docx', 'a.docx'])
    expect(shell.workspace.active).toBe(other.id)
  } finally {
    f.notify.mockReset()
    vi.useRealTimers()
  }
})

it('slow recent files say nothing once read, and show unless the person went elsewhere', async () => {
  vi.useFakeTimers()
  try {
    const answers: Record<string, (file: OfficeFile) => void> = {}
    f.files.get.mockImplementation((id: string) => new Promise((done) => (answers[id] = done)))
    const click = (id: string, kind?: 'code') => shell.openRecent({ id, name: `${id}.md` }, kind)
    const markdown = (id: string) => ({ ...file(id), name: `${id}.md` })
    const shown = () => shell.workspace.tabs.find(({ id }) => id === shell.workspace.active)?.title
    const [first, second] = [click('a'), click('b')]
    await vi.advanceTimersByTimeAsync(1000)
    expect(f.notify).toHaveBeenCalledTimes(2)
    // its tab is being made: the recovery copy is looked for
    let look = () => {}
    f.autosave.get.mockImplementationOnce(
      () => new Promise((done) => (look = () => done(undefined))),
    )
    answers.a!(markdown('a'))
    await vi.advanceTimersByTimeAsync(0)
    await click('a')
    expect(f.notify).toHaveBeenCalledTimes(2)
    look()
    await first
    expect(shown()).toBe('a.md')
    // the tab shown meanwhile is the other file's, not one the person went to
    answers.b!(markdown('b'))
    await second
    expect(shown()).toBe('b.md')
    // Open with
    const third = click('c', 'code')
    await vi.advanceTimersByTimeAsync(1000)
    const other = (await shell.openFile(file('d')))!
    answers.c!(markdown('c'))
    await third
    expect(titles()).toContain('c.md')
    expect(shell.workspace.active).toBe(other.id)
  } finally {
    vi.useRealTimers()
  }
})

it('a recent file removed in another window opens nothing and leaves the list', async () => {
  await shell.refreshRecent()
  f.files.get.mockResolvedValue(undefined)
  f.files.recent.mockResolvedValue([record('b')])
  await shell.openRecent({ id: 'a', name: 'a.docx' })
  expect(titles()).toEqual([])
  expect(shell.recent.files.map(({ id }) => id)).toEqual(['b'])
})

it('one stored file that cannot be read hides no other, drops no star and is said once', async () => {
  f.settings.get.mockImplementation(async (key: string, fallback: unknown) =>
    key === 'shell.starred' ? ['bad'] : fallback,
  )
  f.files.recent.mockImplementation(async (soFar: (files: RecentFile[]) => Promise<void>) => {
    await soFar([record('a')])
    throw new Error('unreadable')
  })
  for (let i = 0; i < 2; i++) {
    await shell.refreshRecent()
    await vi.waitFor(() => expect(shell.recent.loaded).toBe(true))
  }
  await vi.waitFor(() => expect(notified()).toEqual(['storageUnavailable']))
  expect(shell.recent.files.map(({ id }) => id)).toEqual(['a'])
  expect(shell.recent.unavailable).toBe(false)
  expect(shell.recent.starred).toEqual(['bad'])
})

it('a recent file that cannot be read says so and can be tried again', async () => {
  f.files.get.mockRejectedValueOnce(new Error('unreadable'))
  await shell.openRecent({ id: 'a', name: 'a.docx' })
  expect(notified()).toEqual(['openNamedFailed'])
  await shell.openRecent({ id: 'a', name: 'a.docx' })
  expect(titles()).toEqual(['a.docx'])
})

it('with browser storage full a file opens and the notice says its copy is not kept', async () => {
  f.files.open.mockResolvedValue([file('new')])
  f.files.notKept.mockImplementation((id: string) => (id === 'new' ? full : undefined))
  await shell.openFiles()
  expect(titles()).toEqual(['new.docx'])
  expect(notified()).toEqual(['errorStorageFull'])
})

it('an unedited file whose copy is not kept gets no recovery copy when its editor mounts', async () => {
  const { connect } = await import('../src/lib/workspace/editor')
  f.files.get.mockResolvedValue(undefined)
  f.files.notKept.mockImplementation((id: string) => (id === 'full' ? full : undefined))
  const armed: unknown[] = []
  for (const id of ['full', 'gone']) {
    const tab = (await shell.openFile(file(id)))!
    tab.frame = document.body.appendChild(document.createElement('iframe'))
    connect(tab)
    tab.channel!.onmessage!(new MessageEvent('message', { data: { type: 'mounted' } }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    armed.push(tab.autosaveTimer !== undefined)
    clearTimeout(tab.autosaveTimer)
  }
  expect(armed).toEqual([false, true])
})

it('a restored document that browser storage has no room for fails the import', async () => {
  const { appHost } = await import('../src/settings/transfer-app')
  f.files.fromFile.mockResolvedValue(file('new'))
  await appHost().addFile(file('a'))
  f.files.notKept.mockReturnValue(full)
  await expect(appHost().addFile(file('a'))).rejects.toBe(full)
})

it('neither the last session nor Open waits for a slow first listing', async () => {
  let list: (files: RecentFile[]) => void = () => {}
  let read = false
  f.files.recent.mockImplementation(async (soFar: (files: RecentFile[]) => Promise<void>) => {
    const whole = new Promise((resolve) => (list = resolve))
    // the listing goes on to read files only once the tabs have read theirs
    void soFar([record('a')])?.then(() => (read = shell.workspace.tabs.length > 0))
    return whole
  })
  f.settings.get.mockImplementation(async (key: string, fallback: unknown) =>
    key === 'shell.session'
      ? {
          tabs: [{ id: 't', kind: 'docs', fileId: 'a', title: 'a.docx', dirty: false }],
          active: 't',
        }
      : key === 'shell.starred'
        ? ['b']
        : fallback,
  )
  await shell.restoreSession('home')
  expect(titles()).toEqual(['a.docx'])
  await vi.waitFor(() => expect(read).toBe(true))
  f.files.open.mockResolvedValueOnce([file('one')]).mockResolvedValueOnce([file('two')])
  await shell.openFiles()
  await shell.openFiles()
  expect(titles()).toEqual(['a.docx', 'one.docx', 'two.docx'])
  // a refresh settles with what is known, and keeps the star of the file still missing
  await shell.refreshRecent()
  expect(shell.recent.loaded).toBe(false)
  expect(shell.recent.files.map(({ id }) => id)).toEqual(['a'])
  expect(shell.recent.starred).toEqual(['b'])
  list([record('a'), record('b')])
  await vi.waitFor(() => expect(shell.recent.loaded).toBe(true))
  expect(shell.recent.files).toHaveLength(2)
  expect(shell.recent.starred).toEqual(['b'])
  expect(f.settings.set).not.toHaveBeenCalledWith('shell.starred', expect.anything())
})
