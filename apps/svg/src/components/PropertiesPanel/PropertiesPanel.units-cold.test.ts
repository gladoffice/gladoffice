// SPDX-License-Identifier: Apache-2.0
// A value typed with a unit before the unit parser has loaded (docs/spec/shell.md, Units
// inside number fields). A file of its own: the parser stays loaded after the first use.
import { fireEvent, render, within } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { makeProject } from '../../bones/testing'
import type { BoneNode } from '../../bones/types'
import { createText } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import PropertiesPanel from './PropertiesPanel.svelte'

function typeCold() {
  const editor = new Editor()
  const text = (id: string) => createText({ id, text: 'Hi', fontSize: 40 }) as BoneNode
  editor.document.replaceProject(
    makeProject({ bones: [], nodes: [text('label'), text('other')] }),
    true,
  )
  enterMode(editor, 'design')
  editor.selection.select(['label'])
  const view = render(PropertiesPanel, { context: editorContext(editor) })
  flushSync()
  const size = within(view.container).getByRole('spinbutton', { name: 'Size' }) as HTMLInputElement
  size.value = '12pt'
  fireEvent.input(size)
  fireEvent.blur(size)
  flushSync()
  const sizeOf = (id: string) =>
    (editor.document.project.nodes[id] as { fontSize?: number }).fontSize
  return { editor, size, sizeOf }
}

it('a value typed with a unit before the parser is there applies once it is', async () => {
  const kept = typeCold()
  const left = typeCold()
  expect(kept.size.value).toBe('12pt')
  expect(kept.sizeOf('label')).toBe(40)
  // it was typed for the layer selected then
  left.editor.selection.select(['other'])
  flushSync()
  await vi.dynamicImportSettled()
  flushSync()
  expect(kept.sizeOf('label')).toBe(16)
  expect(kept.size.value).toBe('16')
  expect([left.sizeOf('label'), left.sizeOf('other')]).toEqual([40, 40])
})
