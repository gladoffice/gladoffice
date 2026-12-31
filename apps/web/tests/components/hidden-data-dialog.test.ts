// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Inspect document dialog (docs/spec/office-hidden-data.md, Editors).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import type { HiddenFinding } from '@gladoffice/ooxml-repair/hidden-data'

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false
  this.dispatchEvent(new Event('close'))
}

const f = vi.hoisted(() => {
  const captured = { id: 'report', name: 'Report.docx', bytes: new Uint8Array([1]) }
  return {
    captured,
    tabs: [] as {
      id: string
      kind: string
      title: string
      editRev: number
      closed?: boolean
      file?: { id: string; name: string }
    }[],
    inspect: vi.fn(async (): Promise<HiddenFinding[]> => []),
    remove: vi.fn(async () => new Uint8Array([2])),
    capture: vi.fn(async () => captured),
    reopen: vi.fn(async (_tab: unknown, _file: unknown, options: { canClose?: () => boolean }) =>
      options.canClose?.() === false ? undefined : { id: 'next' },
    ),
    notify: vi.fn(),
  }
})
vi.mock('@gladoffice/ooxml-repair/hidden-data', async (original) => ({
  ...(await original<object>()),
  inspectHiddenData: f.inspect,
  removeHiddenData: f.remove,
}))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key}(${Object.values(params).join(', ')})` : key,
  currentLang: () => 'en',
}))
vi.mock('../../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../../src/lib/workspace/state.svelte', () => ({
  findTab: (id: string) => f.tabs.find((tab) => tab.id === id),
}))
const returnFocus = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/workspace/save', () => ({
  captureTab: f.capture,
  captureRev: () => 3,
  returnFocus,
}))
vi.mock('../../src/lib/workspace/tabs', () => ({
  hiddenDataKind: () => 'docx',
  reopenUnsaved: f.reopen,
}))

const { ui } = await import('../../src/lib/ui.svelte')
const { default: HiddenDataDialog } = await import('../../src/components/HiddenDataDialog.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  ui.inspectDocument = undefined
  flushSync()
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  f.tabs = []
  vi.clearAllMocks()
})

async function open(findings: HiddenFinding[]) {
  const tab = { id: 't1', kind: 'docs', title: 'Report.docx', editRev: 3, file: f.captured }
  f.tabs = [createComponentProps(tab)]
  f.inspect.mockResolvedValue(findings)
  component = mount(HiddenDataDialog, { target: document.body })
  ui.inspectDocument = 't1'
  flushSync()
  await vi.waitFor(() => expect(f.inspect).toHaveBeenCalledWith(f.captured.bytes, 'docx'))
  await Promise.resolve()
  flushSync()
  return document.querySelector<HTMLDialogElement>('#hidden-data-dialog')!
}
const button = (dialog: HTMLElement, command: string) =>
  dialog.querySelector<HTMLButtonElement>(`[data-command="dialog.hidden-data.${command}"]`)
const boxes = (dialog: HTMLElement) => [
  ...dialog.querySelectorAll<HTMLInputElement>('input[type=checkbox]'),
]

it('its close hands the focus back to the editor of the tab it opened for', async () => {
  const dialog = await open([])
  dialog.close()
  expect(returnFocus).toHaveBeenCalledWith(f.tabs[0])
})

it('lists the categories found with their counts, ticked by default, and warns where content goes', async () => {
  const dialog = await open([
    {
      category: 'properties',
      count: 2,
      items: [
        { field: 'author', text: 'Jane Doe' },
        { field: 'company', text: 'Acme Corp' },
      ],
    },
    { category: 'comments', count: 1, items: [] },
    { category: 'hidden-text', count: 1, items: [{ text: 'secret' }] },
  ])
  expect(dialog.open).toBe(true)
  expect(dialog.classList).toContain('gladoffice-dialog')
  expect(boxes(dialog).map((box) => [box.value, box.checked])).toEqual([
    ['properties', true],
    ['comments', false],
    ['hidden-text', false],
  ])
  const row = (category: string) => dialog.querySelector(`[data-category="${category}"]`)!
  expect(row('properties').textContent).toContain('hiddenDataProperties')
  expect(row('properties').querySelector('.hidden-data-count')!.textContent).toBe('2')
  expect(row('properties').textContent).toContain('hiddenDataItemAuthor(Jane Doe)')
  expect(row('hidden-text').textContent).toContain('secret')
  expect(row('hidden-text').querySelector('.hidden-data-warning')).not.toBeNull()
  expect(row('comments').querySelector('.hidden-data-warning')).toBeNull()
  // Cancel, then the primary Remove, last
  const actions = [...dialog.querySelectorAll('.gladoffice-dialog-actions button')]
  expect(actions.map((action) => (action as HTMLElement).dataset.command)).toEqual([
    'dialog.hidden-data.cancel',
    'dialog.hidden-data.remove',
  ])
  expect(actions.at(-1)!.classList).toContain('gladoffice-dialog-primary')
  button(dialog, 'cancel')!.click()
  flushSync()
  expect(ui.inspectDocument).toBeUndefined()
  expect(f.remove).not.toHaveBeenCalled()
})

it('Remove takes the chosen categories out of a fresh capture and reopens the tab unsaved', async () => {
  const dialog = await open([
    { category: 'properties', count: 1, items: [] },
    { category: 'comments', count: 1, items: [] },
  ])
  boxes(dialog)[1]!.click()
  flushSync()
  button(dialog, 'remove')!.click()
  flushSync()
  expect(ui.inspectDocument).toBeUndefined()
  await vi.waitFor(() => expect(f.reopen).toHaveBeenCalled())
  expect(f.capture).toHaveBeenCalledTimes(2)
  const chosen = ['properties', 'comments']
  expect(f.remove).toHaveBeenCalledWith(f.captured.bytes, 'docx', chosen, undefined, undefined, [])
  expect(f.reopen).toHaveBeenCalledWith(
    f.tabs[0],
    expect.objectContaining({ id: 'report', bytes: new Uint8Array([2]) }),
    expect.objectContaining({ carried: true }),
  )
  await vi.waitFor(() => expect(f.notify).toHaveBeenCalled())
  expect(f.notify.mock.calls[0]![0]()).toBe('hiddenDataRemoved')
})

it('Remove names the PivotTables that may still hold what it removed', async () => {
  const dialog = await open([{ category: 'hidden-rows-columns', count: 1, items: [] }])
  f.remove.mockImplementationOnce(async (...args: unknown[]) => {
    ;(args[5] as string[]).push('Sales', 'Costs')
    return new Uint8Array([2])
  })
  if (!boxes(dialog)[0]!.checked) boxes(dialog)[0]!.click()
  flushSync()
  button(dialog, 'remove')!.click()
  await vi.waitFor(() => expect(f.notify).toHaveBeenCalledTimes(2))
  const [text, ...how] = f.notify.mock.calls[1]!
  expect(text()).toBe('hiddenDataPivots(Sales and Costs)')
  expect(how).toEqual([false, undefined, { stay: true }])
})

it('an edit made while Remove runs keeps the tab and removes nothing', async () => {
  const dialog = await open([{ category: 'properties', count: 1, items: [] }])
  // the edit lands after the capture Remove cleans (revision 3)
  f.remove.mockImplementationOnce(async () => {
    f.tabs[0]!.editRev = 4
    return new Uint8Array([2])
  })
  button(dialog, 'remove')!.click()
  flushSync()
  await vi.waitFor(() => expect(f.notify).toHaveBeenCalled())
  expect(await f.reopen.mock.results[0]!.value).toBeUndefined()
  expect(f.notify.mock.calls[0]![0]()).toBe('hiddenDataChanged')
  expect(f.notify.mock.calls[0]![1]).toBe(true)
})

it("an item's field and slide are data, said in the interface language", async () => {
  const dialog = await open([
    {
      category: 'properties',
      count: 2,
      items: [{ field: 'last-modified-by', text: 'John Roe' }, { text: 'Client: Contoso' }],
    },
    {
      category: 'notes',
      count: 2,
      items: [
        { slide: 3, text: 'Say hello' },
        { slide: 4, text: '', pictures: true },
      ],
    },
  ])
  const items = (category: string) =>
    [...dialog.querySelectorAll(`[data-category="${category}"] .hidden-data-items li`)].map(
      (li) => li.textContent,
    )
  expect(items('properties')).toEqual(['hiddenDataItemLastModifiedBy(John Roe)', 'Client: Contoso'])
  expect(items('notes')).toEqual([
    'hiddenDataItemSlide(3, Say hello)',
    'hiddenDataItemSlidePictures(4)',
  ])
})

it('Remove is disabled with nothing ticked', async () => {
  const dialog = await open([{ category: 'comments', count: 3, items: [] }])
  expect(button(dialog, 'remove')!.disabled).toBe(true)
})

it('Edit… opens Document properties in the tab', async () => {
  const dialog = await open([
    { category: 'properties', count: 1, items: [{ field: 'author', text: 'Jane Doe' }] },
    { category: 'comments', count: 1, items: [] },
  ])
  // only the Document properties row has it
  expect(
    dialog.querySelectorAll('[data-command="dialog.hidden-data.edit-properties"]'),
  ).toHaveLength(1)
  const edit = button(dialog, 'edit-properties')!
  expect(edit.closest('[data-category]')!.getAttribute('data-category')).toBe('properties')
  expect(edit.textContent).toBe('hiddenDataEditProperties')
  const send = vi.fn()
  Object.assign(f.tabs[0]!, { send })
  edit.click()
  flushSync()
  expect(ui.inspectDocument).toBeUndefined()
  expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'document-properties' })
  expect(f.remove).not.toHaveBeenCalled()
})

it('reports a failed ZIP check in the dialog notice', async () => {
  const { inspectHiddenData } = await vi.importActual<
    typeof import('@gladoffice/ooxml-repair/hidden-data')
  >('@gladoffice/ooxml-repair/hidden-data')
  f.inspect.mockImplementationOnce(() => inspectHiddenData(f.captured.bytes, 'xlsx'))
  const dialog = await open([])
  await vi.waitFor(() => expect(f.notify).toHaveBeenCalled())
  expect(f.notify.mock.calls[0]![0]()).toMatch(/^hiddenDataFailed\(/)
  expect(dialog.open).toBe(false)
  expect(dialog.textContent).not.toContain('hiddenDataNone')
})

it('a document without hidden data says so and offers only Close', async () => {
  const dialog = await open([])
  expect(dialog.textContent).toContain('hiddenDataNone')
  expect(boxes(dialog)).toEqual([])
  const actions = [...dialog.querySelectorAll<HTMLElement>('.gladoffice-dialog-actions button')]
  expect(actions.map((action) => action.dataset.command)).toEqual(['dialog.hidden-data.close'])
  actions[0]!.click()
  flushSync()
  expect(ui.inspectDocument).toBeUndefined()
})

it('a save that ends while the dialog is open keeps the categories as the user ticked them', async () => {
  f.capture.mockImplementation(async () => {
    // the capture reads the tab's file, as the workspace's does
    void f.tabs[0]?.file
    return f.captured
  })
  const dialog = await open([{ category: 'comments', count: 1, items: [] }])
  boxes(dialog)[0]!.click()
  flushSync()
  f.tabs[0]!.file = { id: 'report', name: 'Report.docx' }
  flushSync()
  await Promise.resolve()
  flushSync()
  expect(boxes(dialog).map((box) => box.checked)).toEqual([true])
  expect(f.inspect).toHaveBeenCalledOnce()
})

/** a password is tried with 100,000 rounds of a hash: seconds on a busy machine */
const CRYPTO = { timeout: 30_000 }

it('a document with a password says that it cannot be inspected', async () => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  const book = resolve(import.meta.dirname, '../../../../e2e/fixtures/protected/book.xlsx')
  const bytes = new Uint8Array(readFileSync(book))
  f.capture.mockResolvedValueOnce({ id: 'report', name: 'Report.xlsx', bytes })
  f.tabs = [{ id: 't1', kind: 'sheets', title: 'Report.xlsx', editRev: 3, file: f.captured }]
  component = mount(HiddenDataDialog, { target: document.body })
  ui.inspectDocument = 't1'
  flushSync()
  await vi.waitFor(() => expect(f.notify).toHaveBeenCalled(), CRYPTO)
  expect(f.notify.mock.calls[0]![0]()).toMatch(/protected with a password/)
  expect(f.inspect).not.toHaveBeenCalled()
}, 60_000)

it("a workbook under Excel's own password is inspected, and Remove writes it under that password again", async () => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  const { decryptDocx } = await import('@gladoffice/docs-core/docx-crypto')
  const book = resolve(import.meta.dirname, '../../../../e2e/fixtures/protected/excel-own.xlsx')
  const bytes = new Uint8Array(readFileSync(book))
  const { plain } = await decryptDocx(bytes, 'VelvetSweatshop')
  f.capture.mockResolvedValue({ id: 'report', name: 'Report.xlsx', bytes })
  f.inspect.mockResolvedValue([{ category: 'properties', count: 1, items: [] }])
  f.tabs = [{ id: 't1', kind: 'sheets', title: 'Report.xlsx', editRev: 3, file: f.captured }]
  component = mount(HiddenDataDialog, { target: document.body })
  ui.inspectDocument = 't1'
  flushSync()
  const dialog = document.querySelector<HTMLDialogElement>('#hidden-data-dialog')!
  await vi.waitFor(() => expect(button(dialog, 'remove')).not.toBeNull(), CRYPTO)
  expect(f.inspect).toHaveBeenCalledWith(plain, 'docx')
  button(dialog, 'remove')!.click()
  await vi.waitFor(() => expect(f.reopen).toHaveBeenCalled(), CRYPTO)
  expect(f.remove).toHaveBeenCalledWith(plain, 'docx', ['properties'], undefined, undefined, [])
  const written = (f.reopen.mock.calls[0]![1] as { bytes: Uint8Array }).bytes
  expect((await decryptDocx(written, 'VelvetSweatshop')).plain).toEqual(new Uint8Array([2]))
}, 60_000)
