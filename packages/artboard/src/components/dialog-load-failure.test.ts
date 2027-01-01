// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A dialog or a show whose own code cannot load is closed again, so the shortcuts work and
// its command asks again (docs/spec/editors/design.md, First open).
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

const offline = vi.hoisted(() => () => {
  throw new TypeError('Failed to fetch dynamically imported module')
})
vi.mock('./dialogs/ChoiceDialog.svelte', offline)
vi.mock('./dialogs/ExportDialog.svelte', offline)
vi.mock('./dialogs/ResizeDialog.svelte', offline)
vi.mock('./dialogs/BackgroundMusicDialog.svelte', offline)
vi.mock('./dialogs/DocumentPropertiesDialog.svelte', offline)
vi.mock('./dialogs/SiteSettingsDialog.svelte', offline)
vi.mock('./dialogs/PublishSiteDialog.svelte', offline)
vi.mock('./dialogs/PresentMode.svelte', offline)
vi.mock('./video/audio/open', offline)

import { render } from '@testing-library/svelte'
import AddClipMenu from './video/audio/AddClipMenu.svelte'
import { addClipMenu } from './video/addClip'
import { editor } from '../store/editorStore.svelte'
import { createText } from '../utils/factory'
import { closeEditor, elements, openEditor, stubBrowser } from './test-editor'
import { offerRecording } from './offer-recording'
import { choiceDialog } from './overlays.svelte'
import { keepInk } from './show/keep-ink'
import { ui } from './uiState.svelte'
import { registerArtboardCapabilities } from '../host/capabilities'
import { clearToast, lastToast } from '../../dev/src/toasts'

beforeAll(stubBrowser)
afterEach(() => {
  closeEditor()
  clearToast()
})

const open = async () => {
  await openEditor([createText({ id: 'x', text: 'Hi', x: 0, y: 0, width: 100, height: 40 })])
  editor.select(['x'])
  clearToast()
}
/** Delete takes the selected text off the page: the shortcuts are on */
const deletes = () => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
  return elements().length === 0
}

it.each([
  'resize',
  'background-music',
  'document-properties',
  'site-settings',
  'publish-site',
] as const)(
  'the %s dialog closes again when its code cannot load, and the shortcuts work',
  async (name) => {
    await open()
    ui.dialog = name
    await vi.waitFor(() => expect(lastToast()?.kind).toBe('error'), 20_000)
    flushSync()
    expect(ui.dialog).toBe(null)
    expect(deletes()).toBe(true)
  },
  30_000,
)

it('an Export dialog that cannot load leaves nothing for the next one', async () => {
  await open()
  ui.exportDoc = editor.doc
  ui.exportPreset = { format: 'gif' }
  ui.dialog = 'export'
  await vi.waitFor(() => expect(lastToast()?.kind).toBe('error'), 20_000)
  flushSync()
  expect([ui.dialog, ui.exportPreset, ui.exportDoc]).toEqual([null, null, null])
}, 30_000)

it('a question whose dialog cannot load is answered as dismissed, and the shortcuts work', async () => {
  await open()
  const answer = choiceDialog({ title: 'Export', choices: [{ id: 'export', label: 'Export' }] })
  expect(await answer).toBe(null)
  expect(lastToast()?.kind).toBe('error')
  expect(deletes()).toBe(true)
}, 30_000)

it('the ink of a show is kept when its question cannot be asked, also after another question', async () => {
  await open()
  const ink = { [editor.page.id]: [{ d: 'M1 1 L9 9' }] }
  await choiceDialog({ title: 'Export', choices: [{ id: 'export', label: 'Export' }] }).then(() =>
    keepInk(ink),
  )
  expect(elements()).toHaveLength(2)
  editor.undo()
  expect(elements()).toHaveLength(1)
}, 30_000)

it('a recording whose question cannot be asked is offered as a file once more', async () => {
  await open()
  const save = vi.fn(async () => false)
  await offerRecording(save, new Blob(['take']), 'Voice Recording.webm')
  expect(save).toHaveBeenCalledTimes(2)
}, 30_000)

it('a show whose code cannot load ends, and the shortcuts work', async () => {
  await open()
  ui.presenting = true
  await vi.waitFor(() => expect(lastToast()?.kind).toBe('error'), 20_000)
  flushSync()
  expect(ui.presenting).toBe(false)
  expect(deletes()).toBe(true)
}, 30_000)

it('a show with PowerPoint’s own effects waits for their player, and starts without one that cannot load', async () => {
  let fail = () => {}
  const player = new Promise<never>((_, reject) => (fail = () => reject(new Error('offline'))))
  registerArtboardCapabilities({ pptxPlayer: () => player })
  const text = createText({ id: 'x', text: 'Hi', x: 0, y: 0, width: 100, height: 40 })
  text.animation = {
    ...{ effect: 'rise', duration: 1000, delay: 0, trigger: 'click', order: 1 },
    pptxPreset: 'entr:42:0',
  }
  await openEditor([text])
  clearToast()
  ui.presenting = true
  flushSync()
  await new Promise((done) => setTimeout(done, 50))
  // the show's code is asked for (and fails here) only once the player has answered
  expect(ui.presenting).toBe(true)
  fail()
  await vi.waitFor(() => expect(lastToast()?.kind).toBe('error'), 20_000)
  flushSync()
  expect(ui.presenting).toBe(false)
}, 30_000)

it('an audio lane’s + whose picker or menu cannot load says so and closes', async () => {
  await open()
  const onclose = vi.fn()
  const menu = render(AddClipMenu, { lane: 'music', at: 0, add: vi.fn(), onclose })
  await vi.waitFor(() => expect(lastToast()?.kind).toBe('error'), 20_000)
  expect(onclose).toHaveBeenCalledOnce()
  menu.unmount()
  clearToast()
  addClipMenu('sfx')
  await vi.waitFor(() => expect(lastToast()?.kind).toBe('error'), 20_000)
}, 60_000)

it('a dialog that cannot load leaves the one opened since alone', async () => {
  await open()
  ui.dialog = 'resize'
  flushSync()
  ui.dialog = 'shortcuts'
  await vi.waitFor(() => expect(lastToast()?.kind).toBe('error'), 20_000)
  flushSync()
  expect(ui.dialog).toBe('shortcuts')
}, 30_000)
