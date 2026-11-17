// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The SVG assets dialog (File › New from asset…, Home's SVG Vector card; docs/spec/svg-editor.md,
// SVG assets): a pick opens the asset in a new SVG tab and closes the dialog; a failed pick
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
  opened: [] as { asset: { id: string }; kind: string }[],
  fail: false,
  notices: [] as boolean[],
}))
vi.mock('@gladoffice/svg/asset-picker', async () => ({
  default: (await import('./AssetPickerStub.svelte')).default,
}))
vi.mock('../../src/svg-assets', () => ({
  openSvgAsset: vi.fn(
    async (asset: { id: string }, open: (file: { name: string }) => { saveAsFirst: boolean }) => {
      if (calls.fail) throw new Error('HTTP 404')
      open({ name: `${asset.id}.svg` })
    },
  ),
}))
vi.mock('../../src/lib/workspace.svelte', () => ({
  createTab: vi.fn((kind: string, file: { name: string }) => {
    calls.opened.push({ asset: { id: file.name.replace(/\.svg$/, '') }, kind })
    return { saveAsFirst: false }
  }),
}))
vi.mock('../../src/lib/notices.svelte', () => ({
  notify: vi.fn((_message: unknown, error = false) => calls.notices.push(error)),
}))

import SvgAssetsDialog from '../../src/components/SvgAssetsDialog.svelte'
import { ui } from '../../src/lib/ui.svelte'

beforeEach(() => {
  calls.opened = []
  calls.fail = false
  calls.notices = []
  // jsdom has no modal dialogs: open and close as a browser does
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
  ui.svgAssets = true
})
const mounted = new Set<() => void>()
afterEach(() => {
  for (const done of mounted) done()
  mounted.clear()
  ui.svgAssets = false
  document.body.replaceChildren()
})

function open() {
  const container = document.body.appendChild(document.createElement('div'))
  const component = mount(SvgAssetsDialog, { target: container })
  flushSync()
  const done = () => {
    if (mounted.delete(done)) void unmount(component)
  }
  mounted.add(done)
  const view = { ...within(container), unmount: done }
  const dialog = container.querySelector('dialog')!
  const asset = (name: string) => view.getByRole('button', { name })
  return { view, dialog, asset }
}

it('the dialog opens modally, and a pick opens the asset in a new SVG tab and closes it', async () => {
  const { dialog, asset } = open()
  expect(dialog.open).toBe(true)
  asset('Dog').click()
  await vi.waitFor(() => expect(calls.opened).toEqual([{ asset: { id: 'svg-dog' }, kind: 'svg' }]))
  await tick()
  expect(dialog.open).toBe(false)
  expect(ui.svgAssets).toBe(false)
})

it('a pick that fails says so and keeps the dialog open', async () => {
  calls.fail = true
  const { dialog, asset } = open()
  asset('Ball').click()
  await vi.waitFor(() => expect(calls.notices).toEqual([true]))
  expect(calls.opened).toEqual([])
  expect(dialog.open).toBe(true)
  expect(ui.svgAssets).toBe(true)
})

it('Close and a click on the backdrop close the dialog', () => {
  const first = open()
  first.view.getByRole('button', { name: 'Close' }).click()
  expect(first.dialog.open).toBe(false)
  expect(ui.svgAssets).toBe(false)
  first.view.unmount()

  ui.svgAssets = true
  const second = open()
  vi.spyOn(second.dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 400, 300))
  // inside the box: stays open
  fireEvent.click(second.dialog, { clientX: 200, clientY: 200 })
  expect(second.dialog.open).toBe(true)
  fireEvent.click(second.dialog, { clientX: 20, clientY: 20 })
  expect(second.dialog.open).toBe(false)
  expect(ui.svgAssets).toBe(false)
})
