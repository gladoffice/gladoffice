// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Comments panel's name is the app's one name (docs/spec/shell.md, Settings › Comments).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import CommentsPanel from './CommentsPanel.svelte'

beforeEach(() => localStorage.clear())
afterEach(() => document.body.replaceChildren())

function panel() {
  editor.loadDoc(createDocument({ width: 1920, height: 1080 }))
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(CommentsPanel, { target })
  flushSync()
  const post = (text: string) => {
    const box = target.querySelector<HTMLTextAreaElement>('[data-comment-text]')!
    box.value = text
    box.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    target.querySelector<HTMLButtonElement>('[data-comment-post]')!.click()
    flushSync()
    return editor.page?.comments?.at(-1)?.author
  }
  return { target, app, post }
}

it('the Comments panel shows and edits the one name', () => {
  // no name yet: the panel asks, and posting stores it as the one name
  const first = panel()
  const name = first.target.querySelector<HTMLInputElement>('[data-comment-author]')!
  name.value = 'Grace'
  name.dispatchEvent(new Event('input', { bubbles: true }))
  expect(first.post('Looks good')).toBe('Grace')
  expect(localStorage.getItem('gladoffice-name')).toBe('Grace')
  expect(localStorage.getItem('gladoffice-comment-author')).toBeNull()
  void unmount(first.app)
  document.body.replaceChildren()

  // an old comment author moves over; the panel does not ask again
  localStorage.clear()
  localStorage.setItem('gladoffice-comment-author', 'Ada')
  const second = panel()
  expect(second.target.querySelector('[data-comment-author]')).toBeNull()
  expect(second.post('Hi')).toBe('Ada')
  // a change made in Settings reaches the open panel
  localStorage.setItem('gladoffice-name', 'Lin')
  window.dispatchEvent(new StorageEvent('storage', { key: 'gladoffice-name' }))
  flushSync()
  expect(second.post('Again')).toBe('Lin')
  void unmount(second.app)
})
