// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Remove Background (docs/spec/editors.md, Remove Background): the artboard's side of the
// shared dialog.
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'

const shared = vi.hoisted(() => ({ openRemoveBackground: vi.fn() }))
vi.mock('@gladoffice/cutout', () => shared)

import { editor, findElement } from '../../store/editorStore.svelte'
import { createDocument, createImage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import RemoveBackgroundDialog from './RemoveBackgroundDialog.svelte'

afterEach(() => {
  ui.dialog = null
  shared.openRemoveBackground.mockReset()
  document.body.replaceChildren()
})

function withPicture() {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = [createImage({ id: 'pic', src: 'data:image/png;base64,AA==' })]
  editor.loadDoc(doc)
  editor.select(['pic'])
}
const src = () => (findElement(editor.page, 'pic') as { src: string }).src

it('applies the cut-out picture as one undoable change', async () => {
  shared.openRemoveBackground.mockResolvedValue({ dataUrl: 'data:image/png;base64,CUT' })
  withPicture()
  render(RemoveBackgroundDialog)
  ui.dialog = 'remove-background'
  flushSync()
  expect(shared.openRemoveBackground).toHaveBeenCalledWith(
    expect.objectContaining({ src: 'data:image/png;base64,AA==' }),
  )
  await vi.waitFor(() => expect(src()).toBe('data:image/png;base64,CUT'))
  expect(ui.dialog).toBe(null)
  editor.undo()
  expect(src()).toBe('data:image/png;base64,AA==')
})

it('a cancelled dialog changes nothing, and one the editor closes is aborted', async () => {
  shared.openRemoveBackground.mockResolvedValue(null)
  withPicture()
  render(RemoveBackgroundDialog)
  ui.dialog = 'remove-background'
  flushSync()
  await vi.waitFor(() => expect(ui.dialog).toBe(null))
  expect(src()).toBe('data:image/png;base64,AA==')

  shared.openRemoveBackground.mockReturnValue(new Promise(() => {}))
  ui.dialog = 'remove-background'
  flushSync()
  const { signal } = shared.openRemoveBackground.mock.calls[1]![0] as { signal: AbortSignal }
  ui.dialog = null
  flushSync()
  expect(signal.aborted).toBe(true)
})
