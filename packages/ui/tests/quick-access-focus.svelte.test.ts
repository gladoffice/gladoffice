// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import FileMenu from '../src/FileMenu.svelte'
import QuickAccess from '../src/QuickAccess.svelte'

// docs/spec/accessibility.md, Keyboard
const noop = () => {}
// jsdom has no popovers
Object.assign(HTMLElement.prototype, { showPopover: noop, hidePopover: noop })
let stop = noop
afterEach(() => stop())

function show(on: { canSave?: boolean; canUndo?: boolean; canRedo?: boolean }) {
  const target = document.body.appendChild(document.createElement('div'))
  const props = $state({
    lang: 'en',
    canSave: false,
    canUndo: false,
    canRedo: false,
    ...on,
    onSave: () => (props.canSave = false),
    onUndo: () => (props.canUndo = false),
    onRedo: () => (props.canRedo = false),
  })
  const file = mount(FileMenu, {
    target,
    props: { lang: 'en', onOpen: noop, onSave: noop, onSaveAs: noop },
  })
  const quick = mount(QuickAccess, { target, props })
  flushSync()
  stop = () => {
    void unmount(file)
    void unmount(quick)
    target.remove()
  }
  const button = (id: string) => target.querySelector<HTMLElement>(`[data-command="${id}"]`)!
  const press = (id: string) => {
    button(id).focus()
    button(id).click()
    flushSync()
    return document.activeElement
  }
  return { props, button, press }
}

it('a quick button that goes off hands the focus to the next one on, else the one before, else File', () => {
  const { props, button, press } = show({ canUndo: true, canRedo: true })
  expect(press('quick.undo')).toBe(button('quick.redo'))
  // a button that goes off while the focus is elsewhere takes none
  button('quick.redo').blur()
  props.canRedo = false
  flushSync()
  expect(document.activeElement).toBe(document.body)
  stop()
  const before = show({ canSave: true, canUndo: true })
  expect(before.press('quick.undo')).toBe(before.button('quick.save'))
  stop()
  const none = show({ canUndo: true })
  expect(none.press('quick.undo')).toBe(none.button('file-menu.trigger'))
})

it('Save hands the focus to File, never to Undo', () => {
  const { button, press } = show({ canSave: true, canUndo: true })
  expect(press('quick.save')).toBe(button('file-menu.trigger'))
})

it('Enter held on a quick button or on File presses it once', () => {
  const { button } = show({ canUndo: true })
  for (const id of ['quick.undo', 'file-menu.trigger'])
    for (const repeat of [false, true]) {
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        repeat,
        bubbles: true,
        cancelable: true,
      })
      button(id).dispatchEvent(event)
      expect(event.defaultPrevented).toBe(repeat)
    }
})
