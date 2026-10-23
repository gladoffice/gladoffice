// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Draw tab (docs/spec/parity/slides-replacement.md, rows 101–103).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import DrawPanel from './DrawPanel.svelte'

afterEach(() => {
  ui.pen = null
  document.body.replaceChildren()
})

it('pen colours are named, not read out as hex codes', async () => {
  editor.loadDoc(createDocument({ width: 1920, height: 1080 }))
  render(DrawPanel)
  flushSync()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-draw-panel] button')!)
  const names = [...document.querySelectorAll('[data-pen-color]')].map((b) =>
    b.getAttribute('aria-label'),
  )
  expect(names).toHaveLength(10)
  expect(names).toContain('Black')
  expect(names).toContain('Dark red')
  expect(names.filter((n) => !n || n.startsWith('#'))).toEqual([])
})

it('leaving the Draw panel puts the pen down', async () => {
  editor.loadDoc(createDocument({ width: 1920, height: 1080 }))
  const panel = render(DrawPanel)
  flushSync()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-pen="0"]')!)
  expect(ui.pen).not.toBeNull()
  ui.drawShape = 'rect'
  panel.unmount()
  flushSync()
  expect(ui.pen).toBeNull()
  expect(ui.drawShape).toBeNull()
})

it('Esc in the Draw panel puts the pen down', async () => {
  editor.loadDoc(createDocument({ width: 1920, height: 1080 }))
  render(DrawPanel)
  flushSync()
  const pen = document.querySelector<HTMLButtonElement>('[data-pen="1"]')!
  await fireEvent.click(pen)
  expect(ui.pen).not.toBeNull()
  // a key on the panel's controls never reaches the window
  let reached = false
  const seen = () => (reached = true)
  window.addEventListener('keydown', seen)
  await fireEvent.keyDown(pen, { key: 'Escape' })
  window.removeEventListener('keydown', seen)
  expect(ui.pen).toBeNull()
  expect(reached).toBe(false)
  expect(pen.getAttribute('aria-pressed')).toBe('false')
})
