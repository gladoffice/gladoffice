// SPDX-License-Identifier: Apache-2.0
// Code mode's pane when Code & Text's entry cannot load (docs/spec/svg-editor.md, Code mode).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { createDefaultProject } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import CodePane from './CodePane.svelte'

const network = vi.hoisted(() => ({ offline: true }))

vi.mock('@gladoffice/code', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@gladoffice/code')>()
  return {
    get CodeField() {
      if (network.offline) throw new Error('Failed to fetch dynamically imported module')
      return actual.CodeField
    },
  }
})

afterEach(() => document.body.replaceChildren())

it('offline, the pane says so, and opening Code mode again loads the field', async () => {
  const editor = new Editor({ project: createDefaultProject() })
  enterMode(editor, 'code')
  const view = render(CodePane, { context: editorContext(editor) })
  await vi.waitFor(
    () => expect(view.getByRole('alert').textContent).toMatch(/could not be loaded/),
    { timeout: 20_000 },
  )
  network.offline = false
  enterMode(editor, 'design')
  flushSync()
  enterMode(editor, 'code')
  flushSync()
  await vi.waitFor(() => expect(view.container.querySelector('.cm-editor')).not.toBeNull(), {
    timeout: 20_000,
  })
  expect(view.queryByRole('alert')).toBeNull()
})
