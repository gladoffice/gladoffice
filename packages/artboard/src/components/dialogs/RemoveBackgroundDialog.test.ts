// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Remove Background (docs/spec/editors.md, Remove Background).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createImage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import RemoveBackgroundDialog from './RemoveBackgroundDialog.svelte'

afterEach(() => {
  ui.dialog = null
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

it('a picture that loads after the dialog closed is not read', () => {
  // pictures load when the test says so
  const loading: { onload: (() => void) | null }[] = []
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 4
      naturalHeight = 4
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      crossOrigin = ''
      src = ''
      constructor() {
        loading.push(this)
      }
    },
  )
  const read = vi.fn(() => ({ data: new Uint8ClampedArray(64) }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage() {},
    getImageData: read,
    putImageData() {},
  } as never)

  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = [createImage({ id: 'pic', src: 'data:image/png;base64,AA==' })]
  editor.loadDoc(doc)
  editor.select(['pic'])
  ui.dialog = 'remove-background'
  render(RemoveBackgroundDialog)
  flushSync()
  expect(loading).toHaveLength(1)
  // closed before the picture arrived
  ui.dialog = null
  flushSync()
  loading[0]!.onload?.()
  expect(read).not.toHaveBeenCalled()
})
