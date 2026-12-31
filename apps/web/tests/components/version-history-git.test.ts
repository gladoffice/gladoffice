// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Version history in a git folder (docs/spec/git-folder.md, Version history in a git folder).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { GitVersion } from '@gladoffice/platform'

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false
  this.dispatchEvent(new Event('close'))
}

const f = vi.hoisted(() => ({
  tabs: [] as { id: string; kind: string; title: string; file?: { id: string; name: string } }[],
  path: '/work/Report.gladdoc' as string | undefined,
  versions: [] as GitVersion[],
  local: [] as { id: string; name: string; size: number; savedAt: number }[],
  failure: undefined as string | undefined,
  reads: 0,
  settled: Promise.resolve(),
  summary: vi.fn(async () => 'text, comments'),
  restore: vi.fn(async () => {}),
  note: vi.fn(async () => true),
  enable: vi.fn(async () => true),
  disable: vi.fn(async () => {}),
}))
vi.mock('@gladoffice/platform', () => ({
  platform: {
    gitFolder: {},
    files: { path: (id: string) => (id === 'report' ? '/work/Report.gladdoc' : undefined) },
  },
}))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: string) => key,
  currentLang: () => 'en',
}))
vi.mock('../../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../../src/lib/workspace/state.svelte', () => ({
  findTab: (id: string) => f.tabs.find((tab) => tab.id === id),
}))
vi.mock('../../src/lib/workspace/save', () => ({
  localVersionsSettled: async () => {},
  returnFocus: vi.fn(),
}))
vi.mock('../../src/versions/store', () => ({
  versionStore: () => ({ list: async () => f.local }),
}))
vi.mock('../../src/versions/actions', () => ({
  canRestore: () => true,
  canCompare: () => false,
  previewVersion: vi.fn(),
  previewFile: vi.fn(),
  restoreVersion: vi.fn(),
  compareVersion: vi.fn(),
  compareFile: vi.fn(),
}))
vi.mock('../../src/git-folder/shell', () => ({
  gitHistoryPath: async () => f.path,
  gitVersions: async () => {
    f.reads++
    if (f.failure) throw new Error(f.failure)
    return f.versions
  },
  // the second read starts in a turn of its own: Vitest 4 hands the real shell to an import()
  // made while the dialog's other one (the summary's) still awaits this mock
  versionsSettled: async () => {
    await f.settled
    await new Promise((done) => setTimeout(done))
  },
  gitVersionSummary: f.summary,
  restoreGitVersion: f.restore,
  editGitNote: f.note,
  enableGitFolder: f.enable,
  disableGitFolder: f.disable,
}))

const { ui } = await import('../../src/lib/ui.svelte')
const { notify } = await import('../../src/lib/notices.svelte')
const { default: VersionHistoryDialog } =
  await import('../../src/components/VersionHistoryDialog.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  ui.versionHistory = undefined
  flushSync()
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  vi.clearAllMocks()
})

async function open(): Promise<HTMLDialogElement> {
  f.tabs = [
    { id: 't1', kind: 'docs', title: 'Report', file: { id: 'report', name: 'Report.gladdoc' } },
  ]
  component = mount(VersionHistoryDialog, { target: document.body })
  ui.versionHistory = 't1'
  flushSync()
  const dialog = document.querySelector<HTMLDialogElement>('#version-history-dialog')!
  await vi.waitFor(() => {
    flushSync()
    expect(dialog.querySelector('.version-list, .version-none')).not.toBeNull()
  })
  return dialog
}
const button = (dialog: HTMLElement, command: string) =>
  dialog.querySelector<HTMLButtonElement>(`[data-command="dialog.version-history.${command}"]`)

it('in a git folder the dialog lists the versions with their messages, notes and what changed', async () => {
  f.path = '/work/Report.gladdoc'
  f.versions = [
    { id: 'b2', time: 2_000, message: 'Sent to Anna', note: 'final' },
    { id: 'a1', time: 1_000, message: 'Save: Report.gladdoc (text)' },
  ]
  const dialog = await open()
  const rows = [...dialog.querySelectorAll('.version-row')].map((row) => row.textContent)
  expect(rows[0]).toContain('Sent to Anna')
  expect(rows[0]).toContain('final')
  expect(rows[1]).toContain('Save: Report.gladdoc (text)')
  await vi.waitFor(() => {
    flushSync()
    expect(dialog.querySelector('.version-row')!.textContent).toContain('text, comments')
  })
  expect(f.summary).toHaveBeenCalledWith('/work/Report.gladdoc', 'Report.gladdoc', f.versions[0])
  // a note is edited in place; turning on is not offered again
  expect(button(dialog, 'git-folder')).toBeNull()
  button(dialog, 'note')!.click()
  await vi.waitFor(() => expect(f.note).toHaveBeenCalledWith('/work/Report.gladdoc', f.versions[0]))
  // Restore commits at once
  button(dialog, 'restore')!.click()
  await vi.waitFor(() => expect(f.restore).toHaveBeenCalled())
})

it('a version git is still committing joins the open list once made', async () => {
  let made!: () => void
  f.settled = new Promise((resolve) => (made = resolve))
  f.path = '/work/Report.gladdoc'
  f.versions = [{ id: 'a1', time: 1_000, message: 'first' }]
  const dialog = await open()
  f.versions = [{ id: 'b2', time: 2_000, message: 'second' }, ...f.versions]
  made()
  await vi.waitFor(() => {
    flushSync()
    expect(dialog.querySelectorAll('.version-row')).toHaveLength(2)
  })
  expect(dialog.querySelector('.version-row')!.textContent).toContain('second')
})

it('Stop keeping history turns the folder off and keeps its versions', async () => {
  f.path = '/work/Report.gladdoc'
  f.versions = [{ id: 'a1', time: 1_000, message: 'Save: Report.gladdoc' }]
  const dialog = await open()
  button(dialog, 'git-folder-stop')!.click()
  await vi.waitFor(() => expect(f.disable).toHaveBeenCalledWith(f.tabs[0]))
  expect(ui.versionHistory).toBeUndefined()
})

it('a history folder with no version yet still offers Stop keeping history', async () => {
  f.path = '/work/Report.gladdoc'
  f.versions = []
  const dialog = await open()
  expect(dialog.querySelector('.version-none')).not.toBeNull()
  button(dialog, 'git-folder-stop')!.click()
  await vi.waitFor(() => expect(f.disable).toHaveBeenCalled(), { timeout: 10_000 })
})

it('the list keeps the local versions of the saves git did not take, by time', async () => {
  const local = (id: string, savedAt: number) => ({ id, name: 'Report.gladdoc', size: 3, savedAt })
  const listed = async () => {
    const dialog = await open()
    const values = [...dialog.querySelectorAll<HTMLInputElement>('.version-row input')]
    expect(button(dialog, 'git-folder-stop')).not.toBeNull()
    return values.map((input) => input.value)
  }
  f.path = '/work/Report.gladdoc'
  f.local = [local('l3', 3_000), local('l1', 1_000)]
  f.versions = []
  expect(await listed()).toEqual(['l3', 'l1'])
  ui.versionHistory = undefined
  flushSync()
  await unmount(component!)
  // the folder's history began at 2 s: what it replaced stays out
  f.versions = [{ id: 'g2', time: 2_000, message: 'Save: Report.gladdoc' }]
  expect(await listed()).toEqual(['l3', 'g2'])
  ui.versionHistory = undefined
  flushSync()
  await unmount(component!)
  // git took versions again after a merge: the save during it stays listed
  f.versions = [{ id: 'g4', time: 4_000, message: 'Save: Report.gladdoc' }, ...f.versions]
  expect(await listed()).toEqual(['g4', 'l3', 'g2'])
  f.local = []
})

it('a history that cannot be read says so and still offers Stop keeping history', async () => {
  f.path = '/work/Report.gladdoc'
  f.failure = 'The history of this folder is gone'
  f.local = [{ id: 'l1', name: 'Report.gladdoc', size: 3, savedAt: 1_000 }]
  const dialog = await open()
  f.failure = undefined
  f.local = []
  // the versions kept here meanwhile are listed all the same
  expect(dialog.querySelectorAll('.version-row')).toHaveLength(1)
  expect(notify).toHaveBeenCalledOnce()
  button(dialog, 'git-folder-stop')!.click()
  await vi.waitFor(() => expect(f.disable).toHaveBeenCalled(), { timeout: 10_000 })
})

it('a second read that fails keeps the versions already listed and says nothing', async () => {
  let settle!: () => void
  f.settled = new Promise((resolve) => (settle = resolve))
  f.path = '/work/Report.gladdoc'
  f.versions = [{ id: 'a1', time: 1_000, message: 'first' }]
  const dialog = await open()
  const reads = f.reads
  f.failure = 'The history of this folder is gone'
  settle()
  await vi.waitFor(() => expect(f.reads).toBe(reads + 1))
  await new Promise((done) => setTimeout(done))
  flushSync()
  f.failure = undefined
  f.settled = Promise.resolve()
  expect(dialog.querySelector('.version-message')?.textContent).toBe('first')
  expect(notify).not.toHaveBeenCalled()
})

it('a note kept late leaves the list of the history opened since for another document', async () => {
  f.path = '/work/Report.gladdoc'
  f.versions = [{ id: 'a1', time: 1_000, message: 'first' }]
  const dialog = await open()
  let kept!: (changed: boolean) => void
  const note = new Promise<boolean>((resolve) => (kept = resolve))
  f.note.mockReturnValueOnce(note)
  button(dialog, 'note')!.click()
  await vi.waitFor(() => expect(f.note).toHaveBeenCalled())
  f.tabs.push({ ...f.tabs[0]!, id: 't2' })
  ui.versionHistory = 't2'
  flushSync()
  await vi.waitFor(() => {
    flushSync()
    expect(dialog.querySelector('.version-row')).not.toBeNull()
  })
  kept(true)
  await note
  await new Promise((done) => setTimeout(done))
  flushSync()
  expect(dialog.querySelector('.version-row')).not.toBeNull()
})

it('a file on disk outside a git folder offers Keep history in a folder', async () => {
  f.path = undefined
  const dialog = await open()
  expect(dialog.querySelector('.version-none')).not.toBeNull()
  expect(button(dialog, 'note')).toBeNull()
  expect(button(dialog, 'git-folder-stop')).toBeNull()
  button(dialog, 'git-folder')!.click()
  await vi.waitFor(() => expect(f.enable).toHaveBeenCalled())
})
