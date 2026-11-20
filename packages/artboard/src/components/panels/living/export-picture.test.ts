// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// One living picture's export (docs/spec/living-photo.md, 5): the Export dialog opens on a
// one-page document of the picture's frame with MP4 chosen; GIF is offered smaller.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import type { ArtboardDocument, ImageElement } from '../../../types'
import { editor } from '../../../store/editorStore.svelte'
import { createDocument, createImage, createPage, createShape } from '../../../utils/factory'
import { ui } from '../../uiState.svelte'
import ExportDialog from '../../dialogs/ExportDialog.svelte'
import { exportLivingPicture } from './export-picture'

vi.mock('../../config', () => ({
  getEditorConfig: () => ({ saveExport: vi.fn(async () => true) }),
}))
const calls = vi.hoisted(
  () =>
    [] as {
      doc: ArtboardDocument
      opts: { format: string; fps: number; resolution: unknown; pages: number[] }
    }[],
)
vi.mock('../../../export/video', () => ({
  exportVideo: async (doc: ArtboardDocument, opts: (typeof calls)[number]['opts']) => {
    calls.push({ doc, opts })
    return { blob: new Blob(), ext: 'mp4', notes: [], simplified: [], skipped: [] }
  },
}))

afterEach(() => {
  calls.length = 0
  ui.dialog = null
  document.body.replaceChildren()
})

const exportNow = async () => {
  await fireEvent.click(document.querySelector('dialog .modal-footer button')!)
  // the dialog loads the video export on demand: slow on a loaded machine
  await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 15_000 })
  return calls[0]!
}

it('the export of one picture opens the Export dialog on its frame with MP4 chosen', async () => {
  const el: ImageElement = {
    ...createImage({ src: 'data:image/png;base64,iVBORw0KGgo=', width: 600, height: 400 }),
    id: 'sea',
    animation: {
      effect: 'living-photo',
      trigger: 'loop',
      duration: 4000,
      delay: 0,
      order: 0,
    },
  }
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [{ ...createPage(), elements: [createShape(), el] }, createPage()]
  editor.loadDoc(doc)
  render(ExportDialog)
  exportLivingPicture('sea')
  flushSync()
  await tick()
  const { doc: out, opts } = await exportNow()
  expect(out).toMatchObject({ width: 600, height: 400 })
  expect(out.pages).toHaveLength(1)
  expect(opts).toMatchObject({ format: 'mp4', fps: 30, resolution: 1080, pages: [0] })
  // the open document is the editor's again once the dialog closes
  await vi.waitFor(() => expect(ui.exportDoc).toBeNull(), { timeout: 15_000 })
  expect(editor.doc.pages).toHaveLength(2)
  // an id that is not a picture opens nothing
  exportLivingPicture('none')
  expect(ui.exportDoc).toBeNull()

  // GIF: smaller (its long side at most 640 px) and smoother
  calls.length = 0
  exportLivingPicture('sea')
  flushSync()
  await tick()
  await fireEvent.click(document.querySelector('[title="Export as Animated GIF"]')!)
  await tick()
  expect((await exportNow()).opts).toMatchObject({ format: 'gif', fps: 15, resolution: 360 })
})
