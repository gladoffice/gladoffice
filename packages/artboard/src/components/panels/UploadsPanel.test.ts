// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Uploads panel (docs/spec/editors.md, Video and audio): a file it cannot take says so.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { overlays } from '../overlays.svelte'
import UploadsPanel from './UploadsPanel.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({}) }))

afterEach(() => document.body.replaceChildren())

it('an unsupported file says it could not be imported', async () => {
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
  overlays.toast = null
  const panel = render(UploadsPanel)
  flushSync()
  const input = panel.container.querySelector<HTMLInputElement>('[data-uploads-input]')!
  const file = new File(['RIFF'], 'clip.avi', { type: 'video/x-msvideo' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await fireEvent.change(input)
  await vi.waitFor(() => expect(overlays.toast?.message).toBe('Could not import clip.avi'))
  panel.unmount()
})
