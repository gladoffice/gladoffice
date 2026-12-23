// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Insert › Zoom (docs/spec/editors.md, Zoom).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import ZoomDialog from './ZoomDialog.svelte'

const raster = vi.hoisted(() => vi.fn<() => Promise<string>>())
const showToast = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/ui/toast-bus', async (original) => ({
  ...(await original<typeof import('@gladoffice/ui/toast-bus')>()),
  showToast,
}))
vi.mock('../../export/rasterize', async (original) => ({
  ...(await original<object>()),
  rasterizePageToDataUrl: raster,
}))

let app: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (app) void unmount(app)
  app = undefined
  ui.dialog = null
  raster.mockReset()
  document.body.replaceChildren()
})

const load = () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [createPage(), createPage()]
  editor.loadDoc(doc)
  ui.dialog = 'zoom-slide'
  app = mount(ZoomDialog, { target: document.body })
  flushSync()
}
const pick = () => document.querySelectorAll<HTMLButtonElement>('[data-zoom-pick]')[1]!
const insert = () => document.querySelector<HTMLButtonElement>('[data-zoom-insert]')!

it('a zoom that cannot be drawn keeps the dialog and its choice, and says so', async () => {
  load()
  pick().click()
  flushSync()
  raster.mockRejectedValueOnce(new Error('no canvas'))
  insert().click()
  await vi.waitFor(() =>
    expect(showToast).toHaveBeenCalledWith(
      'The design could not be changed.',
      'error',
      expect.any(Error),
    ),
  )
  flushSync()
  expect(ui.dialog).toBe('zoom-slide')
  expect(pick().getAttribute('aria-pressed')).toBe('true')
  raster.mockResolvedValue('data:image/png;base64,AAAA')
  insert().click()
  await vi.waitFor(() => expect(ui.dialog).toBeNull())
  expect(editor.page.elements).toHaveLength(1)
})

it('a zoom drawn after the dialog closed leaves the one opened since, with its choice', async () => {
  load()
  pick().click()
  flushSync()
  let drawn!: (src: string) => void
  raster.mockReturnValueOnce(new Promise((resolve) => (drawn = resolve)))
  insert().click()
  await vi.waitFor(() => expect(raster).toHaveBeenCalled())
  const cancel = document.querySelector<HTMLButtonElement>('[data-command="dialog.zoom.Cancel"]')!
  cancel.click()
  flushSync()
  ui.dialog = 'zoom-slide'
  flushSync()
  pick().click()
  flushSync()
  drawn('data:image/png;base64,AAAA')
  await vi.waitFor(() => expect(editor.page.elements).toHaveLength(1))
  await vi.waitFor(() => expect(insert().disabled).toBe(false))
  expect(ui.dialog).toBe('zoom-slide')
  expect(pick().getAttribute('aria-pressed')).toBe('true')
})
