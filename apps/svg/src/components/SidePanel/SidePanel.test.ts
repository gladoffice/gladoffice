// SPDX-License-Identifier: Apache-2.0
// The inspector's phone toggle (docs/spec/svg-editor.md, Look: Phone layout).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { Editor, editorContext } from '../../store/editor.svelte'
import SidePanel from './SidePanel.svelte'

afterEach(() => document.body.replaceChildren())

describe('inspector', () => {
  it('the Inspector button opens and closes the inspector', async () => {
    const view = render(SidePanel, { context: editorContext(new Editor()) })
    const panel = view.getByRole('complementary', { name: 'Inspector' })
    const button = view.getByRole('button', { name: 'Inspector' })
    // closed at first: on a phone the canvas keeps the room
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(panel.classList.contains('is-open')).toBe(false)
    expect(panel.firstElementChild).toBe(button)

    await fireEvent.click(button)
    flushSync()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(panel.classList.contains('is-open')).toBe(true)
    // the tabs stay one press away
    expect(view.getAllByRole('tab')).toHaveLength(3)

    await fireEvent.click(button)
    flushSync()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(panel.classList.contains('is-open')).toBe(false)
  })

  // docs/spec/accessibility.md, Keyboard › Composite widgets
  it('the panel tabs take the arrow keys and Tab enters the tab list once', async () => {
    const view = render(SidePanel, { context: editorContext(new Editor()) })
    const tabs = view.getAllByRole('tab')
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1])
    tabs[0]!.focus()
    await fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(tabs[1])
    await fireEvent.keyDown(tabs[1]!, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(tabs[0])
    await fireEvent.click(tabs[1]!)
    flushSync()
    expect(view.getAllByRole('tab').map((tab) => tab.tabIndex)).toEqual([-1, 0, -1])
  })
})
