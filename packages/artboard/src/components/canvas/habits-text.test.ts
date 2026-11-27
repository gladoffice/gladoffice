// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { createShape, createText } from '../../utils/factory'
import { closeEditor, elements, nodeOf, openEditor, stubBrowser } from '../test-editor'

beforeAll(stubBrowser)
afterEach(closeEditor)

function editText(id: string) {
  const node = nodeOf(id)
  node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
  flushSync()
  return node.querySelector<HTMLElement>('[contenteditable="true"]')!
}

it('the text editor enables spell check', async () => {
  const text = createText({ id: 'text', text: 'A short sentence' })
  await openEditor([text])
  expect(editText(text.id).getAttribute('spellcheck')).toBe('true')
})

it('Ctrl+] and ⌘+[ stay in the text editor and keep layer order', async () => {
  const text = createText({ id: 'text', text: 'Resize this text' })
  await openEditor([createShape({ id: 'behind' }), text, createShape({ id: 'in-front' })])
  const box = editText(text.id)
  const onWindowKey = vi.fn()
  window.addEventListener('keydown', onWindowKey)
  try {
    for (const key of [
      { key: ']', ctrlKey: true },
      { key: '[', metaKey: true },
    ]) {
      const event = new KeyboardEvent('keydown', { ...key, bubbles: true, cancelable: true })
      box.dispatchEvent(event)
      flushSync()
      expect(event.defaultPrevented).toBe(true)
      expect(onWindowKey).not.toHaveBeenCalled()
      expect(elements().map((el) => el.id)).toEqual(['behind', 'text', 'in-front'])
    }
  } finally {
    window.removeEventListener('keydown', onWindowKey)
  }
})

it('a list shows its bullets while it is edited', async () => {
  const text = createText({
    id: 'text',
    text: 'First item\nSecond item',
    listStyle: 'bullet',
    paragraphs: [{ runs: [{ text: 'First item' }] }, { level: 1, runs: [{ text: 'Second item' }] }],
  })
  await openEditor([text])
  const blocks = Array.from(editText(text.id).querySelectorAll<HTMLElement>(':scope > div'))
  expect(blocks.map((block) => [block.textContent, block.dataset.listItem])).toEqual([
    ['First item', 'bullet'],
    ['Second item', 'bullet'],
  ])
  expect(blocks[1]?.style.marginInlineStart).toBe('1.4em')
  // the marker itself, inline on the block (no stylesheet in the editor's opening)
  expect(blocks.map((block) => [block.style.display, block.style.listStyleType])).toEqual([
    ['list-item', 'disc'],
    ['list-item', 'disc'],
  ])
})
