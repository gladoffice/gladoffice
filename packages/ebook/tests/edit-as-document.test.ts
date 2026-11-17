// SPDX-License-Identifier: Apache-2.0
// Edit as a document in the File row (docs/spec/viewers.md, E-book; The viewer frame).
import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import EditAsDocument from '../src/EditAsDocument.svelte'

test('Edit as a document is a menu button in the File row', () => {
  const target = document.body.appendChild(document.createElement('div'))
  const onclick = vi.fn()
  const app = mount(EditAsDocument, {
    target,
    props: { label: 'Edit as a document', busyLabel: 'Converting…', onclick },
  })
  flushSync()
  const button = target.querySelector('button')!
  expect(button.classList.contains('gladoffice-menubar-button')).toBe(true)
  expect(button.textContent).toBe('Edit as a document')
  button.click()
  expect(onclick).toHaveBeenCalledOnce()
  void unmount(app)
  target.remove()
})
