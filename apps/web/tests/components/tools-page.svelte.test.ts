// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Tools page, its frame and its shortcuts (docs/spec/tools.md).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { fireEvent, within } from '@testing-library/dom'

const f = vi.hoisted(() => ({
  tab: undefined as unknown,
  workspace: { active: 'home' },
  createNewFrom: vi.fn(async () => {}),
  inputFiles: vi.fn(async () => [] as File[]),
  openFilesIn: vi.fn(async () => {}),
}))
vi.mock('../../src/lib/workspace.svelte', () => ({
  activate: vi.fn(),
  activeTab: () => f.tab,
  openFilesIn: f.openFilesIn,
  workspace: f.workspace,
}))
vi.mock('../../src/lib/new-link.svelte', () => ({ createNewFrom: f.createNewFrom }))
vi.mock('@gladoffice/platform/browser', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/browser')>()),
  inputFiles: f.inputFiles,
}))

import ToolsPage from '../../src/tools/ToolsPage.svelte'
import { takeFiles } from '../../src/lib/handed-files'
import { homePageRoute, showPage, ui } from '../../src/lib/ui.svelte'
import { tools } from '../../src/tools/registry'
import { shortcuts } from '../../src/tools/shortcuts'

let component: ReturnType<typeof mount> | undefined
const props = $state({ part: '' })
beforeEach(() => {
  vi.clearAllMocks()
  f.tab = undefined
  f.workspace.active = 'home'
  ui.page = 'tools'
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  ui.page = undefined
})

async function show(part = ''): Promise<HTMLElement> {
  const target = document.body.appendChild(document.createElement('div'))
  props.part = part
  component = mount(ToolsPage, { target, props })
  flushSync()
  await tick()
  return target
}

it('the Tools page has Batch convert, the shortcuts and every tool, each a link', async () => {
  const target = await show()
  const links = (group: string) =>
    within(within(target).getByRole('list', { name: group }))
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
  expect(links('Files').slice(0, 2)).toEqual(['#/convert', '#/tools/merge-pdf'])
  expect(links('Files')).toHaveLength(1 + shortcuts.length)
  expect(links('Everyday')).toEqual(tools.map(({ id }) => `#/tools/${id}`))
  expect(ui.pageTitle).toBe('Tools')
  // the page that opens takes no focus
  expect(document.activeElement).toBe(document.body)
})

it('a tool has its name as heading and title, and the way back gives its tile the focus', async () => {
  const target = await show()
  props.part = 'units'
  flushSync()
  await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('Units'))
  expect(document.activeElement?.tagName).toBe('H1')
  expect(ui.pageTitle).toBe('Units')
  expect(within(target).getByRole('link', { name: 'Tools' }).getAttribute('href')).toBe('#/tools')
  props.part = ''
  flushSync()
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('href')).toBe('#/tools/units'))
})

it('an open tool follows its address, and its own changes of it leave it alone', async () => {
  const goTo = (query: string) => {
    history.replaceState(null, '', `#/tools/qr${query && `?${query}`}`)
    showPage('tools', 'tools/qr', query)
    flushSync()
  }
  const target = await show('qr')
  const part = () =>
    within(target)
      .findByRole('tab', { selected: true })
      .then(({ textContent }) => textContent)
  expect(await part()).toBe('Make')
  goTo('do=read')
  expect(await part()).toBe('Read')
  const choose = within(target).getByRole('button', { name: 'Choose picture' })
  goTo('do=read')
  expect(choose.isConnected).toBe(true)
  goTo('')
  expect(await part()).toBe('Make')
  expect(choose.isConnected).toBe(false)
  // the tool writes its address, and then that address is opened from elsewhere
  const make = within(target).getByRole('tab', { name: 'Make' })
  fireEvent.click(within(target).getByRole('tab', { name: 'Read' }))
  await tick()
  expect(location.hash).toBe('#/tools/qr?do=read')
  expect(make.isConnected).toBe(true)
  goTo('')
  expect(await part()).toBe('Make')
})

it('the address of a shortcut shows the page with its tile in focus', async () => {
  const target = await show('remove-background')
  await vi.waitFor(() =>
    expect(document.activeElement).toBe(
      within(target).getByRole('link', { name: 'Remove background' }),
    ),
  )
})

it('the routes of tools are the Tools page, and only they have parts', () => {
  expect(homePageRoute('tools')).toBe('tools')
  expect(homePageRoute('tools/units?from=km')).toBe('tools')
  expect(homePageRoute('convert?to=pdf')).toBe('convert')
  expect(homePageRoute('convert/x')).toBeUndefined()
  expect(homePageRoute('toolsx')).toBeUndefined()
})

it('files dropped on the page go to Batch convert', async () => {
  const target = await show()
  const files = [new File(['x'], 'a.docx')]
  const drop = new Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files } })
  // beside the tiles, on a wide screen
  target.querySelector('.tools-page')!.dispatchEvent(drop)
  expect(drop.defaultPrevented).toBe(true)
  expect(ui.page).toBe('convert')
  expect(takeFiles()).toEqual(files)
})

it('Merge PDFs makes a new PDF of the picked files, and none when the picker is closed', async () => {
  const target = await show()
  const tile = within(target).getByRole('link', { name: 'Merge PDFs' })
  fireEvent.click(tile)
  await tick()
  expect(f.createNewFrom).not.toHaveBeenCalled()
  const files = [new File(['a'], 'a.pdf'), new File(['b'], 'b.pdf')]
  f.inputFiles.mockResolvedValueOnce(files)
  fireEvent.click(tile)
  await vi.waitFor(() =>
    expect(f.createNewFrom).toHaveBeenCalledWith(expect.objectContaining({ id: 'pdf' }), files),
  )
})

it('a shortcut opens the editor and presses its function once that is on', async () => {
  const target = await show()
  const showControl = vi
    .fn()
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({ ok: true, value: { shown: false } })
    .mockResolvedValue({ ok: true, value: { shown: true } })
  f.openFilesIn.mockImplementationOnce(async () => {
    f.workspace.active = 'a'
    f.tab = { id: 'a', kind: 'image', mounted: true, agentMount: { control: { showControl } } }
  })
  fireEvent.click(within(target).getByRole('link', { name: 'Remove background' }))
  await vi.waitFor(() => expect(showControl).toHaveBeenCalledTimes(3))
  expect(f.openFilesIn).toHaveBeenCalledExactlyOnceWith('image')
  expect(showControl).toHaveBeenLastCalledWith({ id: 'image.image.remove-background', run: true })
})

it('a shortcut whose picker is closed leaves the editor in front alone', async () => {
  const showControl = vi.fn()
  f.workspace.active = 'a'
  f.tab = { id: 'a', kind: 'image', mounted: true, agentMount: { control: { showControl } } }
  const shortcut = shortcuts.find(({ id }) => id === 'picture-text')!
  if ('run' in shortcut) await shortcut.run()
  expect(showControl).not.toHaveBeenCalled()
})
