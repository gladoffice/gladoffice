// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { expect, it } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import QuickAccess from '../src/QuickAccess.svelte'

// docs/spec/accessibility.md, Keyboard
it('Undo at the last step hands the focus to Redo', () => {
  const target = document.body.appendChild(document.createElement('div'))
  const props = $state({
    lang: 'en',
    canUndo: true,
    canRedo: true,
    onSave: () => {},
    onUndo: () => (props.canUndo = false),
    onRedo: () => {},
  })
  const component = mount(QuickAccess, { target, props })
  flushSync()
  const button = (id: string) => target.querySelector<HTMLElement>(`[data-command="quick.${id}"]`)!
  button('undo').focus()
  button('undo').click()
  flushSync()
  expect(document.activeElement).toBe(button('redo'))
  // a button that goes off while the focus is elsewhere takes none
  button('redo').blur()
  props.canRedo = false
  flushSync()
  expect(document.activeElement).toBe(document.body)
  void unmount(component)
  target.remove()
})
