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
  /** an asset download that waits for it */
  gate: undefined as Promise<void> | undefined,
  notices: [] as boolean[],
  /** the open tabs: an SVG drawing, a sheet, a design and a drawing locked by another window */
  tabs: [] as {
    id: string
    kind: string
    title: string
    untouched: boolean
    mounted: boolean
    openElsewhere?: boolean
    libraryPending?: Map<string, unknown>
    send(m: unknown): void
  }[],
}))
vi.mock('@gladoffice/svg/asset-picker', async () => ({
  default: (await import('./AssetPickerStub.svelte')).default,
}))
// the picture browser stands in as the same stub (the switch's other library)
vi.mock('@gladoffice/image-editor/library', async () => ({
  default: (await import('./AssetPickerStub.svelte')).default,
}))
// a picture's file, at once (the picture library's stand-in)
vi.mock('@gladoffice/image-editor/library-file', () => ({
  pictureFile: async (pick: { name: string }) => ({ name: `${pick.name}.webp` }),
}))
vi.mock('../../src/svg-assets', () => ({
  svgAssetFile: vi.fn(async (asset: { id: string }) => {
    await calls.gate
    if (calls.fail) throw new Error('HTTP 404')
    return { name: `${asset.id}.svg` }
  }),
}))
vi.mock('../../src/lib/workspace.svelte', () => ({
  createTab: vi.fn((kind: string, file: { name: string }) => {
    calls.opened.push({ name: file.name, kind })
    return { id: 'new', seedFromFile: vi.fn() }
  }),
  findTab: (id: string) => calls.tabs.find((tab) => tab.id === id),
  activate: vi.fn(),
  get workspace() {
    return { tabs: calls.tabs }
  },
}))
vi.mock('../../src/lib/workspace/state.svelte', () => ({
  findTab: (id: string) => calls.tabs.find((tab) => tab.id === id),
  activate: vi.fn(),
}))
vi.mock('../../src/lib/workspace/tabs', () => ({ replaceTab: vi.fn() }))
vi.mock('../../src/lib/notices.svelte', () => ({
  notify: vi.fn((_message: unknown, error = false) => calls.notices.push(error)),
}))

import LibraryDialog from '../../src/components/LibraryDialog.svelte'
import {
  followLibraryRoute,
  libraries,
  libraryLeft,
  openLibrary,
} from '../../src/lib/libraries.svelte'

beforeEach(() => {
  calls.opened = []
  calls.fail = false
  calls.gate = undefined
  calls.notices = []
  calls.tabs = [
    { id: 'drawing', kind: 'svg', title: 'Logo', untouched: false, mounted: true, send: vi.fn() },
    { id: 'notes', kind: 'sheets', title: 'Notes', untouched: false, mounted: true, send: vi.fn() },
    {
      id: 'poster',
      kind: 'design',
      title: 'Poster',
      untouched: false,
      mounted: true,
      send: vi.fn(),
    },
    {
      id: 'locked',
      kind: 'svg',
      title: 'Elsewhere',
      untouched: false,
      mounted: true,
      openElsewhere: true,
      send: vi.fn(),
    },
    {
      id: 'loading',
      kind: 'design',
      title: 'Loading',
      untouched: true,
      mounted: false,
      send: vi.fn(),
    },
  ]
  for (const tab of calls.tabs) tab.libraryPending = new Map()
  history.replaceState(null, '', '#/home')
  // jsdom has no modal dialogs: open and close as a browser does
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
  // a Back that lands (its popstate), as the shell's history queue waits for one
  vi.spyOn(history, 'back').mockImplementation(() => dispatchEvent(new PopStateEvent('popstate')))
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
  expect(location.hash).toBe('#/svg-lib')
  const { dialog, asset } = await open()
  expect(dialog.open).toBe(true)
  expect(dialog.dataset.library).toBe('svg-assets')
  asset('Dog').click()
  await vi.waitFor(() => expect(calls.opened).toEqual([{ name: 'svg-dog.svg', kind: 'svg' }]))
  await tick()
  expect(libraries.view).toBeUndefined()
})

it('Escape closes the dialog before it leaves the page, so the browser gives the focus back', async () => {
  const { dialog } = await open()
  dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
  expect(libraries.view).toBeUndefined()
  expect(dialog.open).toBe(false)
})

it('a choice that fails says so and keeps the dialog open', async () => {
  calls.fail = true
  const { dialog, asset } = await open()
  asset('Ball').click()
  await vi.waitFor(() => expect(calls.notices).toEqual([true]))
  expect(calls.opened).toEqual([])
  expect(dialog.open).toBe(true)
  expect(libraries.view?.library).toBe('svg-assets')
  // review r6 P2: the failed card holds nothing busy; a retry or another card goes ahead
  calls.fail = false
  asset('Dog').click()
  await vi.waitFor(() => expect(calls.opened).toEqual([{ name: 'svg-dog.svg', kind: 'svg' }]))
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

/** the mode dropdown at the right of the view's title */
/** (the shared Select's trigger, its `value` the chosen mode) */
const modeSelect = (dialog: HTMLDialogElement) =>
  dialog.querySelector<HTMLButtonElement>('[data-library-mode] [role="combobox"]')!
/** the mode dropdown's rows, opened */
function modeRows(dialog: HTMLDialogElement): HTMLElement[] {
  if (modeSelect(dialog).getAttribute('aria-expanded') !== 'true') modeSelect(dialog).click()
  flushSync()
  return [...dialog.querySelectorAll<HTMLElement>('[data-library-mode] [role="option"]')]
}
/** picks a mode as the user does: open the list, click its row */
function pickMode(dialog: HTMLDialogElement, value: string): void {
  modeRows(dialog)
    .find((row) => row.dataset.value === value)!
    .click()
  flushSync()
}

it('the mode dropdown lists New file and the tabs that can insert', async () => {
  const { dialog } = await open()
  const select = modeSelect(dialog)
  expect(select.getAttribute('aria-label')).toBe('When you choose an item')
  // from Home: New file; the SVG drawing and the design insert SVG assets; the sheet, the
  // drawing another window edits and the design still loading do not (libraries.md, 3)
  expect(select.value).toBe('')
  expect(modeRows(dialog).map((o) => [o.dataset.value, o.textContent!.trim()])).toEqual([
    ['', 'New file'],
    ['drawing', 'Insert into Logo'],
    ['poster', 'Insert into Poster'],
  ])
  modeSelect(dialog).click()
  flushSync()
  // there and back: from Home, New file is the bare address
  pickMode(dialog, 'drawing')
  expect(location.hash).toBe('#/svg-lib?insert=drawing')
  pickMode(dialog, '')
  expect(location.hash).toBe('#/svg-lib')
})

it('changing the mode replaces the address and the item goes to the chosen tab', async () => {
  const { dialog, asset } = await open()
  const replace = vi.spyOn(history, 'replaceState')
  const push = vi.spyOn(history, 'pushState')
  pickMode(dialog, 'poster')
  expect(location.hash).toBe('#/svg-lib?insert=poster')
  expect(replace).toHaveBeenCalled()
  expect(push).not.toHaveBeenCalled()
  flushSync()
  expect(modeSelect(dialog).value).toBe('poster')
  // never a question: the asset goes into the design, no new tab
  asset('Dog').click()
  const poster = calls.tabs[2]!
  await vi.waitFor(() =>
    expect(poster.send).toHaveBeenCalledWith({
      type: 'library-insert',
      item: { library: 'svg-assets', file: { name: 'svg-dog.svg' } },
      id: expect.any(String),
    }),
  )
  expect(calls.opened).toEqual([])
  // opened over Home, it closes on the design, never Back to Home
  await vi.waitFor(() => expect(location.hash).toBe('#/poster'))
  expect(history.back).not.toHaveBeenCalled()
})

it('an address naming a tab that cannot take the items opens in New file with a notice', async () => {
  libraries.view = undefined
  history.replaceState(null, '', '#/svg-lib?insert=locked')
  expect(followLibraryRoute(location.hash)).toBe(true)
  expect(libraries.view).toEqual({ library: 'svg-assets' })
  expect(location.hash).toBe('#/svg-lib')
  expect(calls.notices).toEqual([false])
})

it('a library opened to insert starts on that tab and New file keeps the tab', async () => {
  openLibrary('svg-assets', { insert: 'drawing' })
  const { dialog } = await open()
  expect(modeSelect(dialog).value).toBe('drawing')
  pickMode(dialog, '')
  expect(location.hash).toBe('#/svg-lib?new=drawing')
})

it("a category link keeps the library's mode: its insert tab and the background", async () => {
  openLibrary('pictures', { insert: 'poster', into: 'background' })
  libraries.view = { ...libraries.view!, query: 'cat' }
  const { dialog } = await open()
  expect(dialog.querySelector('.stub-category')!.getAttribute('href')).toBe(
    '#/image-lib?category=animals&q=cat&insert=poster&into=background',
  )
  // the switch's link to the library in view is this view's own address
  libraries.view = { ...libraries.view!, category: 'nature', type: 'photo' }
  await vi.waitFor(() =>
    expect(dialog.querySelector('[data-library-switch-to="pictures"]')!.getAttribute('href')).toBe(
      '#/image-lib?category=nature&q=cat&type=photo&insert=poster&into=background',
    ),
  )
})

it('the Pictures | SVG switch keeps the search words and the mode', async () => {
  openLibrary('svg-assets', { insert: 'poster' })
  libraries.view = { ...libraries.view!, query: 'cat' }
  const { dialog } = await open()
  const links = () => [...dialog.querySelectorAll<HTMLAnchorElement>('[data-library-switch] a')]
  expect(links().map((a) => [a.textContent!.trim(), a.getAttribute('aria-current')])).toEqual([
    ['Pictures', null],
    ['SVG', 'page'],
  ])
  // a link to the other library's address, for a modified click
  expect(links()[0]!.getAttribute('href')).toBe('#/image-lib?q=cat&insert=poster')
  links()[0]!.click()
  expect(libraries.view).toEqual({ library: 'pictures', query: 'cat', insert: 'poster' })
  expect(location.hash).toBe('#/image-lib?q=cat&insert=poster')
  // the picture library's view, its mode still Insert into the design
  await vi.waitFor(() => expect(dialog.dataset.library).toBe('pictures'))
  await vi.waitFor(() => expect(modeSelect(dialog)?.value).toBe('poster'))
})

it('a choice still loading when the library closed never acts on the library opened again', async () => {
  // review r2 P2-6: Escape during the download, then the library opened again
  let release!: () => void
  calls.gate = new Promise((done) => (release = done))
  const { dialog, asset } = await open()
  asset('Dog').click()
  dialog.close()
  expect(libraries.view).toBeUndefined()
  openLibrary('svg-assets')
  flushSync()
  release()
  // its ticket is void: no tab made, no address changed, the library opened since stays open
  const hash = location.hash
  await new Promise((done) => setTimeout(done, 20))
  expect(calls.opened).toEqual([])
  expect(libraries.view?.library).toBe('svg-assets')
  expect(location.hash).toBe(hash)
})

it('leaving a library voids its choice: the switch, an address such as Settings, a failed download says nothing', async () => {
  // review r4 P2: a slow choice, then the switch to Pictures
  let release!: () => void
  calls.gate = new Promise((done) => (release = done))
  const { dialog, asset } = await open()
  asset('Dog').click()
  dialog.querySelector<HTMLAnchorElement>('[data-library-switch] a')!.click()
  expect(libraries.view?.library).toBe('pictures')
  release()
  await new Promise((done) => setTimeout(done, 20))
  expect(calls.opened).toEqual([])
  expect(libraries.view?.library).toBe('pictures')
  // Back onto Settings (the shell follows Settings before the libraries) ends the opening
  const ticket = libraries.session
  libraryLeft('#/settings')
  expect(libraries.view).toBeUndefined()
  expect(libraries.session).toBe(ticket + 1)
  // a download that fails after the user left: no error from the old opening
  openLibrary('svg-assets')
  flushSync()
  calls.fail = true
  calls.gate = new Promise((done) => (release = done))
  await vi.waitFor(() => asset('Ball'))
  asset('Ball').click()
  dialog.close()
  release()
  await new Promise((done) => setTimeout(done, 20))
  expect(calls.notices).toEqual([])
})

it('Close voids a choice still loading at once, before the dialog’s close event; a switch never blocks the new library', async () => {
  // review r5 P2: the browser delivers `close` later; the download may settle in between
  let release!: () => void
  calls.gate = new Promise((done) => (release = done))
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    setTimeout(() => this.dispatchEvent(new Event('close')), 30)
  }
  const { view, asset } = await open()
  asset('Dog').click()
  view.getByRole('button', { name: 'Close' }).click()
  release()
  await new Promise((done) => setTimeout(done, 10))
  expect(calls.opened).toEqual([])
  await new Promise((done) => setTimeout(done, 40))
  expect(calls.opened).toEqual([])
  // as in the app, one dialog: two would both import the picture browser at the switch, and
  // Vitest 4 hands the second import() of a mocked module the real one
  view.unmount()
  // a slow SVG asset, then the switch to Pictures: the picture is chosen at once
  openLibrary('svg-assets')
  flushSync()
  calls.gate = new Promise((done) => (release = done))
  const again = await open()
  again.asset('Dog').click()
  again.dialog.querySelector<HTMLAnchorElement>('[data-library-switch] a')!.click()
  await vi.waitFor(() => expect(again.dialog.dataset.library).toBe('pictures'))
  calls.gate = undefined
  await vi.waitFor(() => again.asset('Ball'))
  again.asset('Ball').click()
  await vi.waitFor(() => expect(calls.opened.length).toBe(1))
  release()
})

it('a malformed insert address opens the library, never an error (review r2 P2-11)', () => {
  libraries.view = undefined
  expect(() => followLibraryRoute('#/image-lib?insert=%')).not.toThrow()
  expect(libraries.view).toEqual({ library: 'pictures' })
})
