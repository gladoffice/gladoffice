// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Uploads panel (docs/spec/editors.md, Video and audio): a file it cannot take says so.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import UploadsPanel from './UploadsPanel.svelte'
import { clearToast, lastToast } from '../../../dev/src/toasts'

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
  clearToast()
  const panel = render(UploadsPanel)
  flushSync()
  const input = panel.container.querySelector<HTMLInputElement>('[data-uploads-input]')!
  const file = new File(['RIFF'], 'clip.avi', { type: 'video/x-msvideo' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await fireEvent.change(input)
  await vi.waitFor(() => expect(lastToast()?.text).toBe('Could not import clip.avi'))
  expect(lastToast()!.action).toBeUndefined()
  panel.unmount()
})

it('a video the browser cannot read is refused with a plain toast', async () => {
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
  clearToast()
  const panel = render(UploadsPanel)
  flushSync()
  const input = panel.container.querySelector<HTMLInputElement>('[data-uploads-input]')!
  const file = new File(['not a video'], 'fake.mp4', { type: 'video/mp4' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await fireEvent.change(input)
  await vi.waitFor(() =>
    expect(lastToast()?.text).toBe('Could not add fake.mp4: this browser cannot play its video.'),
  )
  // a refusal, not an error: no "Copy error details"
  expect(lastToast()!.action).toBeUndefined()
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

/** the SVG import parses and converts the file, which takes over 1 s on a loaded machine */
const SLOW = { timeout: 10_000 }

it('an uploaded SVG library asset inserts as native elements on a click', async () => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  const svg = readFileSync(
    resolve(process.cwd(), 'src/media/fixtures/objects-crate-shaded-game.svg'),
    'utf8',
  )
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
  const panel = render(UploadsPanel)
  flushSync()
  const input = panel.container.querySelector<HTMLInputElement>('[data-uploads-input]')!
  const file = new File([svg], 'crate.svg', { type: 'image/svg+xml' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await fireEvent.change(input)
  const tile = await vi.waitFor(() => {
    const el = panel.container.querySelector<HTMLElement>('[data-upload="image"]')
    if (!el) throw new Error('no upload yet')
    return el
  }, SLOW)
  expect(tile.draggable).toBe(false)
  await fireEvent.click(tile)
  await vi.waitFor(() => expect(editor.doc.pages[0]!.elements).toHaveLength(1), SLOW)
  const group = editor.doc.pages[0]!.elements[0]!
  expect(group).toMatchObject({ type: 'group', name: 'Crate' })
  expect(editor.selection).toEqual([group.id])
  panel.unmount()
})
