// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Slide Sorter's keys (docs/spec/accessibility.md, Composite widgets).
import { flushSync, mount, unmount } from 'svelte'
import { expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import SlideSorter from './SlideSorter.svelte'

it('Slide Sorter: Space chooses the slide, says so, and Enter opens it', () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [createPage(), createPage(), createPage()]
  editor.loadDoc(doc)
  ui.sorter = true
  const app = mount(SlideSorter, { target: document.body })
  flushSync()
  const states = (name: string) =>
    [...document.querySelectorAll('[data-sorter-slide]')].map((slide) => slide.getAttribute(name))
  const press = (slide: number, key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    document.querySelector(`[data-sorter-slide="${slide}"]`)!.dispatchEvent(event)
    flushSync()
    return event
  }
  expect(press(1, ' ').defaultPrevented).toBe(true)
  expect(editor.pageIndex).toBe(1)
  expect(states('aria-current')).toEqual(['false', 'true', 'false'])
  press(2, ' ', { shiftKey: true })
  expect(states('aria-pressed')).toEqual(['false', 'true', 'true'])
  expect(ui.sorter).toBe(true)
  press(0, 'Enter')
  expect(editor.pageIndex).toBe(0)
  expect(ui.sorter).toBe(false)
  void unmount(app)
})
