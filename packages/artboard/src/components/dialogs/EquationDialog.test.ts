// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Insert › Equation (docs/spec/editors.md, Equations).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ImageElement } from '../../types'
import { createDocument, createImage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import EquationDialog from './EquationDialog.svelte'
import { mathml } from './equation'
import { clearToast, lastToast } from '../../../dev/src/toasts'

const draw = vi.hoisted(() => ({
  picture: async (): Promise<string> => {
    throw new Error('the browser could not draw it')
  },
}))
vi.mock('./equation', async (original) => ({
  ...(await original<object>()),
  rasterizeMathml: () => draw.picture(),
}))

afterEach(() => {
  ui.dialog = null
  clearToast()
  document.body.replaceChildren()
})

const openDialog = async (latex: string) => {
  editor.loadDoc(createDocument({ width: 1920, height: 1080 }))
  ui.dialog = 'equation'
  render(EquationDialog)
  flushSync()
  const input = document.querySelector<HTMLInputElement>('[data-equation-latex]')!
  input.value = latex
  await fireEvent.input(input)
  flushSync()
}

it('a formula the parser rejects says so in the UI language, not the parser’s', async () => {
  const bad = '\\frac{1}{'
  const parsed = mathml(bad)
  expect(parsed).toHaveProperty('error')
  await openDialog(bad)
  const shown = document.querySelector('[data-equation-preview]')!.textContent!.trim()
  expect(shown).toBe('“{” at character 9 is never closed.')
})

it('an equation that cannot be drawn says so and keeps the dialog open', async () => {
  await openDialog('a^2 + b^2 = c^2')
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-equation-apply]')!)
  await vi.waitFor(() => expect(lastToast()?.text).toBe('Could not draw the equation'))
  expect(ui.dialog).toBe('equation')
  expect(editor.doc.pages[0]!.elements).toHaveLength(0)
})

it('an equation cancelled while it is drawn changes nothing', async () => {
  let done: ((src: string) => void) | undefined
  draw.picture = () => new Promise((resolve) => (done = resolve))
  editor.loadDoc(createDocument({ width: 1920, height: 1080 }))
  editor.addElements([createImage({ id: 'eq', src: 'data:,old', equation: 'a' })])
  editor.select(['eq'])
  ui.dialog = 'equation'
  render(EquationDialog)
  flushSync()
  await fireEvent.click(document.querySelector('[data-equation-apply]')!)
  await vi.waitFor(() => expect(done).toBeTypeOf('function'))
  await fireEvent.click(document.querySelector('[data-command="dialog.equation.Cancel"]')!)
  expect(ui.dialog).toBe(null)
  ui.dialog = 'print'
  flushSync()
  done!('data:,late')
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(editor.page.elements.map((el) => (el as ImageElement).src)).toEqual(['data:,old'])
  // the dialog opened since stays
  expect(ui.dialog).toBe('print')
})
