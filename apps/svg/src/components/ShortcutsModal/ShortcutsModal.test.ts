// SPDX-License-Identifier: Apache-2.0
// Help › Keyboard Shortcuts (docs/spec/svg-editor.md, Shortcut labels).
import { render } from '@testing-library/svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { Editor, editorContext } from '../../store/editor.svelte'
import ShortcutsModal from './ShortcutsModal.svelte'

afterEach(() => document.body.replaceChildren())

describe('the shortcuts dialog', () => {
  it('the shortcuts dialog is grouped', () => {
    const view = render(ShortcutsModal, {
      context: editorContext(new Editor()),
      props: { onClose: () => {} },
    })
    const groups = view.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
    expect(groups).toEqual(['Tools', 'Edit', 'View', 'Timeline', 'Path'])
    const table = (name: string) => view.getByRole('table', { name })
    expect(table('Tools').textContent).toContain('Rectangle')
    expect(table('Edit').textContent).toContain('Undo')
    expect(table('View').textContent).toContain('Zoom in')
    expect(table('Timeline').textContent).toContain('Play')
    expect(table('Path').textContent).toContain('Finish')
    // the platform's own modifier, never "Ctrl/Cmd"
    expect(view.container.textContent).not.toContain('/Cmd')
  })

  it('the shortcuts dialog lists the move modifiers', () => {
    const view = render(ShortcutsModal, {
      context: editorContext(new Editor()),
      props: { onClose: () => {} },
    })
    const edit = view.getByRole('table', { name: 'Edit' }).textContent
    expect(edit).toContain('Constrain a move to one axis')
    expect(edit).toContain('Duplicate the selection and move the copies')
    expect(edit).toContain('Move without snapping')
    // the platform's own modifier
    expect(edit).toContain(navigator.platform.includes('Mac') ? '⌘ + drag' : 'Ctrl + drag')
  })
})
