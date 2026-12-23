// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Version history dialog (docs/spec/version-history.md, The dialog).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import type { VersionEntry } from '../../src/versions/store'

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false
  this.dispatchEvent(new Event('close'))
}

const f = vi.hoisted(() => ({
  tabs: [] as { id: string; kind: string; title: string; file?: { id: string; name: string } }[],
  list: vi.fn(async (): Promise<VersionEntry[]> => []),
  preview: vi.fn(async () => {}),
  restore: vi.fn(async () => {}),
  compare: vi.fn(async () => {}),
  compares: false,
  settled: Promise.resolve(),
  returnFocus: vi.fn(),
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
  localVersionsSettled: () => f.settled,
  returnFocus: f.returnFocus,
}))
vi.mock('../../src/versions/store', () => ({ versionStore: () => ({ list: f.list }) }))
vi.mock('../../src/versions/actions', () => ({
  canRestore: (tab: { file?: { name: string } }, entry: VersionEntry) =>
    tab.file?.name.split('.').pop() === entry.name.split('.').pop(),
  canCompare: () => f.compares,
  previewVersion: f.preview,
  restoreVersion: f.restore,
  compareVersion: f.compare,
}))

const { ui } = await import('../../src/lib/ui.svelte')
const { notify } = await import('../../src/lib/notices.svelte')
const { default: VersionHistoryDialog } =
  await import('../../src/components/VersionHistoryDialog.svelte')

const version = (id: string, savedAt: number, name = 'Report.docx'): VersionEntry => ({
  id,
  fileId: 'report',
  name,
  mimeType: 'application/docx',
  size: 2048,
  savedAt,
  digest: id,
})

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  ui.versionHistory = undefined
  flushSync()
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  f.tabs = []
  f.compares = false
  f.settled = Promise.resolve()
  vi.clearAllMocks()
})

async function open(entries: VersionEntry[], file = { id: 'report', name: 'Report.docx' }) {
  f.tabs = [createComponentProps({ id: 't1', kind: 'docs', title: 'Report.docx', file })]
  f.list.mockResolvedValue(entries)
  component = mount(VersionHistoryDialog, { target: document.body })
  ui.versionHistory = 't1'
  flushSync()
  await vi.waitFor(() => expect(f.list).toHaveBeenCalledWith('report'))
  await Promise.resolve()
  flushSync()
  return document.querySelector<HTMLDialogElement>('#version-history-dialog')!
}
const button = (dialog: HTMLElement, command: string) =>
  dialog.querySelector<HTMLButtonElement>(`[data-command="dialog.version-history.${command}"]`)

it('shell: the version history dialog uses the shared dialog frame and lists versions newest first', async () => {
  const dialog = await open([version('new', 2_000_000), version('old', 1_000_000)])
  expect(dialog.open).toBe(true)
  expect(dialog.classList).toContain('gladoffice-dialog')
  expect(dialog.querySelector('h2.gladoffice-dialog-title')!.textContent).toBe('versionHistory')
  const close = dialog.querySelector('.gladoffice-dialog-header')!.lastElementChild!
  expect(close.classList).toContain('gladoffice-dialog-close')
  const rows = [...dialog.querySelectorAll<HTMLInputElement>('input[type=radio]')]
  expect(rows.map((row) => row.value)).toEqual(['new', 'old'])
  // the newest is chosen; each row shows its time and its size
  expect(rows[0]!.checked).toBe(true)
  expect(dialog.querySelector('.version-row')!.textContent).toContain('2.0 kB')
  // the primary, Restore, is last
  const actions = [...dialog.querySelectorAll('.gladoffice-dialog-actions button')]
  expect(actions.at(-1)!.classList).toContain('gladoffice-dialog-primary')
  expect(actions.at(-1)).toBe(button(dialog, 'restore'))
  // the × closes it
  ;(close as HTMLButtonElement).click()
  flushSync()
  expect(ui.versionHistory).toBeUndefined()
  expect(dialog.open).toBe(false)
})

it('its close hands the focus back to the editor of the tab it opened for', async () => {
  const dialog = await open([version('v', 1)])
  expect(f.returnFocus).not.toHaveBeenCalled()
  dialog.close()
  expect(f.returnFocus).toHaveBeenCalledWith(f.tabs[0])
})

it('a document without versions says so and offers no action', async () => {
  const dialog = await open([])
  expect(dialog.querySelector('.version-none')!.textContent).toBe('versionsNone')
  expect(dialog.querySelector('.gladoffice-dialog-actions')).toBeNull()
})

it('a version a save is still keeping joins the open list once kept, and the selection stays', async () => {
  let kept!: () => void
  f.settled = new Promise((resolve) => (kept = resolve))
  // the list opens at once, without waiting
  const dialog = await open([version('old', 1_000_000), version('older', 500_000)])
  const ids = () =>
    [...dialog.querySelectorAll<HTMLInputElement>('input[type=radio]')].map((row) => row.value)
  expect(ids()).toEqual(['old', 'older'])
  f.list.mockResolvedValue([
    version('new', 2_000_000),
    version('old', 1_000_000),
    version('older', 500_000),
  ])
  kept()
  await vi.waitFor(() => {
    flushSync()
    expect(ids()).toEqual(['new', 'old', 'older'])
  })
  // Restore must not move to another version under the pointer
  expect(dialog.querySelector<HTMLInputElement>('input[value=old]')!.checked).toBe(true)
})

it('a list or an action that fails late leaves the history opened since for another document open', async () => {
  let failList!: (error: Error) => void
  let failPreview!: (error: Error) => void
  f.list.mockReturnValueOnce(new Promise((_, reject) => (failList = reject)))
  const dialog = await open([version('v', 1)])
  const openHistory = async (id: string) => {
    ui.versionHistory = id
    await vi.waitFor(() => {
      flushSync()
      expect(dialog.querySelector('.version-row')).not.toBeNull()
    })
  }
  const file = { id: 'notes', name: 'Notes.docx' }
  f.tabs.push({ id: 't2', kind: 'docs', title: 'Notes.docx', file })
  await openHistory('t2')
  failList(new Error('gone'))
  await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1))
  expect(ui.versionHistory).toBe('t2')

  f.preview.mockReturnValueOnce(new Promise((_, reject) => (failPreview = reject)))
  button(dialog, 'preview')!.click()
  flushSync()
  await openHistory('t1')
  failPreview(new Error('gone'))
  await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(2))
  expect(ui.versionHistory).toBe('t1')
})

it('Restore is disabled for a version in another format', async () => {
  const dialog = await open([version('md', 2, 'Report.md'), version('docx', 1)])
  expect(button(dialog, 'restore')!.disabled).toBe(true)
  // Preview still opens it
  expect(button(dialog, 'preview')!.disabled).toBe(false)
  const docx = dialog.querySelector<HTMLInputElement>('input[value=docx]')!
  docx.click()
  flushSync()
  expect(button(dialog, 'restore')!.disabled).toBe(false)
  button(dialog, 'restore')!.click()
  flushSync()
  expect(f.restore).toHaveBeenCalledWith(f.tabs[0], expect.objectContaining({ id: 'docx' }))
  // each action closes the dialog
  expect(ui.versionHistory).toBeUndefined()
})

it('Compare shows only for a format the editor compares and hands it the version', async () => {
  let dialog = await open([version('v', 1)])
  expect(button(dialog, 'compare')).toBeNull()
  button(dialog, 'preview')!.click()
  expect(f.preview).toHaveBeenCalledWith(
    f.tabs[0],
    expect.objectContaining({ id: 'v' }),
    expect.any(String),
  )
  await unmount(component!)
  f.compares = true
  dialog = await open([version('v', 1)])
  button(dialog, 'compare')!.click()
  expect(f.compare).toHaveBeenCalledWith(f.tabs[0], expect.objectContaining({ id: 'v' }))
})

it('a save that ends while the dialog is open keeps the list and the chosen version', async () => {
  const dialog = await open([version('new', 2), version('old', 1)])
  const rows = () => [...dialog.querySelectorAll<HTMLInputElement>('input[type=radio]')]
  rows()[1]!.click()
  flushSync()
  f.tabs[0]!.file = { id: 'report', name: 'Report.docx' }
  flushSync()
  expect(rows().map((row) => row.checked)).toEqual([false, true])
})

it('a save made while the dialog is open joins the list, and a Save As lists the new file', async () => {
  const dialog = await open([])
  const ids = () =>
    [...dialog.querySelectorAll<HTMLInputElement>('input[type=radio]')].map((row) => row.value)
  const listed = (expected: string[]) =>
    vi.waitFor(() => {
      flushSync()
      expect(ids()).toEqual(expected)
    })
  // the first load is through, its second read included
  await vi.waitFor(() => expect(f.list).toHaveBeenCalledTimes(2))
  f.list.mockResolvedValue([version('first', 1)])
  f.tabs[0]!.file = { id: 'report', name: 'Report.docx' }
  await listed(['first'])
  f.list.mockClear()
  f.list.mockResolvedValue([version('copy', 2, 'Copy.docm')])
  f.tabs[0]!.file = { id: 'copy', name: 'Copy.docm' }
  await listed(['copy'])
  expect(f.list).toHaveBeenCalledWith('copy')
  expect(button(dialog, 'restore')!.disabled).toBe(false)
})
