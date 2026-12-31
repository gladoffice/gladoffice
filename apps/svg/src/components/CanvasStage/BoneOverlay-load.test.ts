// SPDX-License-Identifier: Apache-2.0
// The bones' overlay when its chunk does not arrive (docs/spec/svg-bones.md, Editing).
import { setToastEmitter, type ToastData } from '@gladoffice/ui/toast-bus'
import { render } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { bone, makeProject } from '../../bones/testing'
import { Editor, editorContext } from '../../store/editor.svelte'
import CanvasStage from './CanvasStage.svelte'

vi.mock('../../hooks/handles-kit', () => {
  throw new Error('offline')
})
afterEach(() => setToastEmitter(null))

it('an error toast says when the bones could not be loaded', async () => {
  const toasts: ToastData[] = []
  setToastEmitter((toast) => toasts.push(toast))
  const editor = new Editor()
  editor.document.replaceProject(
    makeProject({ bones: [bone('b', null, 100, 100, 0, 50)], nodes: [] }),
    true,
  )
  editor.selection.selectBone('b')
  const { container } = render(CanvasStage, { context: editorContext(editor) })
  await vi.waitFor(() => expect(toasts.map(({ kind }) => kind)).toContain('error'))
  expect(container.querySelector('.bone-overlay')).toBeNull()
})
