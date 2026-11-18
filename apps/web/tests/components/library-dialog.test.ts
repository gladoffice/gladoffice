// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The library dialog (docs/spec/libraries.md, 1 and 3): it loads the view of the library its
// address names; a chosen asset opens in a new SVG tab and closes the library; a failed choice
// says so and stays; Close and the backdrop close it.
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// the shell's theme reads a media query when it loads (before the imports below run)
vi.hoisted(() => {
  window.matchMedia ??= ((query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }) as unknown as MediaQueryList) as typeof window.matchMedia
})
const calls = vi.hoisted(() => ({
  opened: [] as { name: string; kind: string }[],
  fail: false,
  notices: [] as boolean[],
}))
vi.mock('@gladoffice/svg/asset-picker', async () => ({
  default: (await import('./AssetPickerStub.svelte')).default,
}))
vi.mock('../../src/svg-assets', () => ({
  svgAssetFile: vi.fn(async (asset: { id: string }) => {
    if (calls.fail) throw new Error('HTTP 404')
    return { name: `${asset.id}.svg` }
  }),
}))
vi.mock('../../src/lib/workspace.svelte', () => ({
  createTab: vi.fn((kind: string, file: { name: string }) => {
    calls.opened.push({ name: file.name, kind })
    return { id: 'new', saveAsFirst: false }
  }),
}))
vi.mock('../../src/lib/workspace/state.svelte', () => ({
  findTab: () => undefined,
  activate: vi.fn(),
  moveTab: vi.fn(),
  workspace: { tabs: [] },
}))
vi.mock('../../src/lib/workspace/tabs', () => ({ closeTab: vi.fn() }))
vi.mock('../../src/lib/notices.svelte', () => ({
  notify: vi.fn((_message: unknown, error = false) => calls.notices.push(error)),
}))

import LibraryDialog from '../../src/components/LibraryDialog.svelte'
import { libraries, openLibrary } from '../../src/lib/libraries.svelte'

beforeEach(() => {
  calls.opened = []
  calls.fail = false
  calls.notices = []
  history.replaceState(null, '', '#/home')
  // jsdom has no modal dialogs: open and close as a browser does
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
  vi.spyOn(history, 'back').mockImplementation(() => {})
  openLibrary('svg-assets')
})
const mounted = new Set<() => void>()
afterEach(() => {
  for (const done of mounted) done()
  mounted.clear()
  libraries.view = undefined
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function open() {
  const container = document.body.appendChild(document.createElement('div'))
  const component = mount(LibraryDialog, { target: container })
  flushSync()
  const done = () => {
    if (mounted.delete(done)) void unmount(component)
  }
  mounted.add(done)
  const view = { ...within(container), unmount: done }
  const dialog = container.querySelector('dialog')!
  const asset = (name: string) => view.getByRole('button', { name })
  // the view loads on first open
  await vi.waitFor(() => asset('Dog'))
  return { view, dialog, asset }
}

it('the dialog opens modally at its address, and a chosen asset opens in a new SVG tab and closes it', async () => {
  expect(location.hash).toBe('#/svg-assets')
  const { dialog, asset } = await open()
  expect(dialog.open).toBe(true)
  expect(dialog.dataset.library).toBe('svg-assets')
  asset('Dog').click()
  await vi.waitFor(() => expect(calls.opened).toEqual([{ name: 'svg-dog.svg', kind: 'svg' }]))
  await tick()
  expect(libraries.view).toBeUndefined()
})

it('a choice that fails says so and keeps the dialog open', async () => {
  calls.fail = true
  const { dialog, asset } = await open()
  asset('Ball').click()
  await vi.waitFor(() => expect(calls.notices).toEqual([true]))
  expect(calls.opened).toEqual([])
  expect(dialog.open).toBe(true)
  expect(libraries.view?.library).toBe('svg-assets')
})

it('Close and a click on the backdrop close the dialog', async () => {
  const first = await open()
  first.view.getByRole('button', { name: 'Close' }).click()
  expect(first.dialog.open).toBe(false)
  expect(libraries.view).toBeUndefined()
  first.view.unmount()

  openLibrary('svg-assets')
  const second = await open()
  vi.spyOn(second.dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 400, 300))
  // inside the box: stays open
  fireEvent.click(second.dialog, { clientX: 200, clientY: 200 })
  expect(second.dialog.open).toBe(true)
  fireEvent.click(second.dialog, { clientX: 20, clientY: 20 })
  expect(second.dialog.open).toBe(false)
  expect(libraries.view).toBeUndefined()
})
