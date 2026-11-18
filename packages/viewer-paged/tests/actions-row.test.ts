// SPDX-License-Identifier: Apache-2.0
// The DjVu & XPS viewer's controls in the File row (docs/spec/viewers.md, The viewer frame).
import { flushSync, mount, unmount } from 'svelte'
import { expect, test } from 'vitest'
import PagedActions from '../src/PagedActions.svelte'
import { en } from '../src/locales/en'

test('the page buttons are named toolbar buttons', () => {
  const target = document.body.appendChild(document.createElement('div'))
  const ui = { strings: en, lang: 'en', page: 1, count: 3, fit: true, view: undefined }
  const app = mount(PagedActions, { target, props: { ui: ui as never } })
  flushSync()
  const tools = [...target.querySelectorAll<HTMLButtonElement>('button')]
  expect(tools.map((button) => button.getAttribute('aria-label'))).toEqual([
    'Previous page',
    'Next page',
    'Zoom out',
    'Zoom in',
    'Fit width',
  ])
  for (const button of tools) {
    expect(button.classList.contains('gladoffice-tool-button')).toBe(true)
    expect(button.title).toBe(button.getAttribute('aria-label'))
    expect(button.textContent!.trim()).toBe('')
  }
  // the first page cannot go back; Fit width says it is on
  expect(tools[0]!.disabled).toBe(true)
  expect(tools[4]!.getAttribute('aria-pressed')).toBe('true')
  // the page field keeps its own box between the page buttons and the zoom
  expect(target.querySelector('[data-pv-page]')).not.toBeNull()
  void unmount(app)
  target.remove()
})
