// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createText } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import PrintDialog from './PrintDialog.svelte'

afterEach(() => {
  ui.dialog = null
  document.body.replaceChildren()
})

it('a long outline preview lets the user scroll to its final line', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [
    createText({ text: 'Outline title', placeholder: 'title' }),
    createText({ text: Array.from({ length: 100 }, (_, i) => `Outline line ${i + 1}`).join('\n') }),
  ]
  editor.loadDoc(doc)
  ui.dialog = 'print'
  const pane = render(PrintDialog)
  flushSync()
  await fireEvent.click(pane.getByRole('button', { name: 'Outline' }))
  const preview = pane.container.querySelector<HTMLElement>('[data-print-preview]')!
  expect(preview.textContent).toContain('Outline line 100')
  const scroll = preview.firstElementChild as HTMLElement
  expect(getComputedStyle(scroll).overflowY).toBe('auto')
  expect(scroll.getAttribute('tabindex')).toBe('0')
  pane.unmount()
})

it('the page range is marked invalid only while its error shows, and the field names that error', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  editor.loadDoc(doc)
  ui.dialog = 'print'
  const pane = render(PrintDialog)
  flushSync()
  await fireEvent.click(pane.getByRole('button', { name: 'Custom' }))
  const field = pane.getByRole('textbox', { name: 'Page range' })
  // empty: nothing typed yet, no error shown
  expect(field.getAttribute('aria-invalid')).not.toBe('true')
  expect(field.hasAttribute('aria-describedby')).toBe(false)
  await fireEvent.input(field, { target: { value: '9' } })
  expect(field.getAttribute('aria-invalid')).toBe('true')
  const error = document.getElementById(field.getAttribute('aria-describedby')!)
  expect(error?.textContent?.trim()).toBe('Enter slide numbers from 1 to 1, such as 1-3, 5')
  await fireEvent.input(field, { target: { value: '1' } })
  expect(field.getAttribute('aria-invalid')).not.toBe('true')
  expect(field.hasAttribute('aria-describedby')).toBe(false)
  pane.unmount()
})
