// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Insert › Equation (docs/spec/editors.md, Equations).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import EquationDialog from './EquationDialog.svelte'
import { mathml } from './equation'
import { clearToast, lastToast } from '../../../dev/src/toasts'

vi.mock('./equation', async (original) => ({
  ...(await original<object>()),
  rasterizeMathml: async () => {
    throw new Error('the browser could not draw it')
  },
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
  expect(shown).toBe('This formula cannot be read. Check the LaTeX.')
})

it('an equation that cannot be drawn says so and keeps the dialog open', async () => {
  await openDialog('a^2 + b^2 = c^2')
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-equation-apply]')!)
  await vi.waitFor(() => expect(lastToast()?.text).toBe('Could not draw the equation'))
  expect(ui.dialog).toBe('equation')
  expect(editor.doc.pages[0]!.elements).toHaveLength(0)
})
