// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { flushSync, tick } from 'svelte'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

it('Docs Paragraph dialog owns Tab while its ribbon group remains folded open', async () => {
  const view = await nativeRetirementDocs()
  const root = view.target.querySelector<HTMLElement>('.docs-ribbon')!
  const body = root.querySelector<HTMLElement>('.ribbon-body')!
  const groups = [...root.querySelectorAll('.ribbon-group')]
  Object.defineProperty(body, 'clientWidth', { configurable: true, value: 220 })
  Object.defineProperty(body, 'scrollWidth', {
    configurable: true,
    get: () =>
      groups.filter((group) => !group.classList.contains('docs-ribbon-group-folded')).length *
        (root.classList.contains('ribbon-compact') ? 100 : 200) +
      root.querySelectorAll('[data-ribbon-fold]').length * 20,
  })
  window.dispatchEvent(new Event('resize'))
  for (let index = 0; index < 12; index++) await tick()
  root.querySelector<HTMLButtonElement>('[data-ribbon-fold][aria-label="Paragraph"]')!.click()
  flushSync()
  const group = root.querySelector<HTMLElement>('.docs-ribbon-group-open')!
  group.querySelector<HTMLButtonElement>('[data-paragraph-menu="spacing"]')!.click()
  flushSync()
  const options = [...group.querySelectorAll<HTMLButtonElement>('.spacing-menu button')]
  options.find((button) => button.textContent?.trim() === 'Line Spacing Options…')!.click()
  flushSync()
  const dialog = view.target.querySelector<HTMLElement>('[role="dialog"]')!
  expect(dialog).not.toBeNull()
  expect(group.classList.contains('docs-ribbon-group-open')).toBe(true)
  const first = dialog.querySelector<HTMLElement>('[role="tab"]')!
  const last = dialog.querySelector<HTMLElement>('.btn-primary')!
  expect(document.activeElement).toBe(first)
  const before = view.controller.editor.getJSON()
  const selection = view.controller.editor.state.selection.toJSON()

  const forward = new KeyboardEvent('keydown', {
    key: 'Tab',
    bubbles: true,
    cancelable: true,
  })
  first.dispatchEvent(forward)
  // jsdom leaves the normal Tab default action to the browser. The background
  // ribbon must neither prevent it nor move focus to its own hidden controls.
  expect(forward.defaultPrevented).toBe(false)
  expect(dialog.contains(document.activeElement)).toBe(true)

  first.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }),
  )
  expect(document.activeElement).toBe(last)
  last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
  expect(document.activeElement).toBe(first)
  first.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  flushSync()
  expect(view.target.querySelector('[role="dialog"]')).toBeNull()
  expect(view.controller.editor.getJSON()).toEqual(before)
  expect(view.controller.editor.state.selection.toJSON()).toEqual(selection)
})
