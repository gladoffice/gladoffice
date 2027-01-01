// SPDX-License-Identifier: Apache-2.0
// Unsaved work is kept before a file's own script runs (docs/spec/svg-editor.md, Import safety).
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '../store/editor.svelte'
import { frameRunner, previewScript } from './frame'
import { scripted } from './testing'

const frames = () => document.querySelectorAll('iframe')
afterEach(() => void document.body.replaceChildren())

const editorWith = (keepWork: () => Promise<boolean>) =>
  new Editor({
    host: {
      request: () => undefined,
      exportFile: async () => false,
      pickFile: async () => null,
      keepWork,
    },
  })

it.each([
  ['Record script as animation', (editor: Editor) => frameRunner(editor)('<svg/>')],
  [
    'Run script preview',
    (editor: Editor) => {
      editor.document.replaceProject(scripted('<rect width="9" height="9"/>'), true)
      return previewScript(editor)
    },
  ],
] as const)('%s frames the script only once the unsaved work is kept', async (_name, run) => {
  let kept!: (kept: boolean) => void
  const keepWork = vi.fn(() => new Promise<boolean>((resolve) => (kept = resolve)))
  void run(editorWith(keepWork)).catch(() => {})
  await vi.waitFor(() => expect(keepWork).toHaveBeenCalledOnce())
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(frames()).toHaveLength(0)
  kept(true)
  await vi.waitFor(() => expect(frames()).toHaveLength(1))
})

it('a script does not run when the unsaved work could not be kept', async () => {
  const editor = editorWith(async () => false)
  await expect(frameRunner(editor)('<svg/>')).rejects.toThrow('unsaved work')
  editor.document.replaceProject(scripted('<rect width="9" height="9"/>'), true)
  await previewScript(editor)
  expect(frames()).toHaveLength(0)
})
