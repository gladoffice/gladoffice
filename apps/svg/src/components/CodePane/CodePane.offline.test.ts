// SPDX-License-Identifier: Apache-2.0
// Code mode's pane when Code & Text's entry cannot load (docs/spec/svg-editor.md, Code mode).
import { render } from '@testing-library/svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { createDefaultProject } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import CodePane from './CodePane.svelte'

vi.mock('@gladoffice/code', () => ({
  get CodeField() {
    throw new Error('Failed to fetch dynamically imported module')
  },
}))

afterEach(() => document.body.replaceChildren())

it('offline, the pane says to reload the page', async () => {
  const editor = new Editor({ project: createDefaultProject() })
  enterMode(editor, 'code')
  const view = render(CodePane, { context: editorContext(editor) })
  await vi.waitFor(
    () =>
      expect(view.getByRole('alert').textContent).toBe(
        'The code editor could not be loaded. Reload the page to try again.',
      ),
    { timeout: 20_000 },
  )
})
