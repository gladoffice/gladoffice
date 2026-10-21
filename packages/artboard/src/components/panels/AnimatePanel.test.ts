// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Animations pane (docs/spec/editors.md, Emphasis and exit animations).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createText } from '../../utils/factory'
import AnimatePanel from './AnimatePanel.svelte'

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
  delete (HTMLElement.prototype as { animate?: unknown }).animate
})

/** Web Animations as jsdom lacks them: the animations the preview starts */
function recordAnimations() {
  const runs: { cancel: ReturnType<typeof vi.fn> }[] = []
  Object.assign(HTMLElement.prototype, {
    animate() {
      const a = { cancel: vi.fn(), pause: vi.fn(), play: vi.fn() }
      runs.push(a)
      return a
    },
  })
  return runs
}

it('closing the pane stops its canvas preview and leaves no style behind', async () => {
  vi.useFakeTimers()
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [createText({ id: 'a', text: 'Hello' })]
  editor.loadDoc(doc)
  editor.select(['a'])
  // the canvas, as the player finds it
  const viewport = document.body.appendChild(document.createElement('div'))
  viewport.className = 'artboard-viewport'
  const node = viewport.appendChild(document.createElement('div'))
  node.dataset.elId = 'a'
  const styles = () => document.querySelectorAll('style').length
  const before = styles()
  const runs = recordAnimations()

  const pane = render(AnimatePanel)
  flushSync()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-pick-effect="fade"]')!)
  // the entrance is playing on the canvas
  expect(runs.length).toBeGreaterThan(0)
  pane.unmount()
  expect(node.classList.contains('artboard-anim-hidden')).toBe(false)
  expect(runs.every((a) => a.cancel.mock.calls.length > 0)).toBe(true)
  expect(styles()).toBe(before)
  // nothing of the preview runs on afterwards
  vi.advanceTimersByTime(10_000)
  expect(node.classList.contains('artboard-anim-hidden')).toBe(false)
  expect(node.style.animation).toBe('')
})

it('closing a motion path preview restores the canvas position', async () => {
  vi.useFakeTimers()
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [createText({ id: 'moving', x: 10, text: 'Motion' })]
  editor.loadDoc(doc)
  editor.select(['moving'])
  const viewport = document.body.appendChild(document.createElement('div'))
  viewport.className = 'artboard-viewport'
  const node = viewport.appendChild(document.createElement('div'))
  node.dataset.elId = 'moving'
  const pane = render(AnimatePanel)
  flushSync()
  await fireEvent.click(pane.getByRole('button', { name: 'Motion paths' }))
  await fireEvent.click(pane.getByRole('button', { name: 'Line right' }))
  pane.unmount()
  expect(editor.page.elements[0]!.x).toBe(10)
  expect(node.style.translate).toBe('')
  expect(node.style.animation).toBe('')
  expect(node.classList.contains('artboard-anim-hidden')).toBe(false)
  vi.advanceTimersByTime(10_000)
  expect(node.style.translate).toBe('')
})
