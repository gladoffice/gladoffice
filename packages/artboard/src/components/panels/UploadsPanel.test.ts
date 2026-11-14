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
// error toasts offer "Copy error details" here, as in a browser with a clipboard
vi.mock('@gladoffice/platform/error-report', () => ({
  canCopyEditorError: () => true,
  copyEditorError: vi.fn(),
}))
// the browser cannot read this video
vi.mock('../../media/import', async (load) => ({
  ...(await load<typeof import('../../media/import')>()),
  mediaFromFile: async () => null,
}))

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
  expect(overlays.toast!.action).toBeUndefined()
  panel.unmount()
})

it('a video the browser cannot read is refused with a plain toast', async () => {
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
  overlays.toast = null
  const panel = render(UploadsPanel)
  flushSync()
  const input = panel.container.querySelector<HTMLInputElement>('[data-uploads-input]')!
  const file = new File(['not a video'], 'fake.mp4', { type: 'video/mp4' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await fireEvent.change(input)
  await vi.waitFor(() => expect(overlays.toast?.message).toBe('Could not import fake.mp4'))
  // a refusal, not an error: no "Copy error details"
  expect(overlays.toast!.action).toBeUndefined()
  panel.unmount()
})

it('Import HyperFrames composition sits under For developers', () => {
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
  const panel = render(UploadsPanel)
  flushSync()
  const group = panel.container.querySelector('[data-developer-formats]')!
  expect(group.textContent).toContain('For developers')
  expect(group.querySelector('[data-import-hyperframes]')).toBeTruthy()
  // after the upload button and the uploads
  const nodes = [
    ...panel.container.querySelectorAll('[data-import-hyperframes], [data-uploads-input]'),
  ]
  expect(nodes.map((n) => n.hasAttribute('data-import-hyperframes'))).toEqual([false, true])
  panel.unmount()
})
