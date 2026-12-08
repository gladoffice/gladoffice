// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/svelte'
import { expect, it } from 'vitest'
import { parseTextLength } from '../../utils/fontSteps'
import NumberField from './NumberField.svelte'

it('a field named by a row heading has that accessible name', () => {
  const { getByRole } = render(NumberField, { value: 12, onCommit: () => {}, ariaLabel: 'Gap' })
  expect(getByRole('textbox', { name: 'Gap' })).toBeTruthy()
})

it('a field that leaves on Enter commits once and hands Ctrl+Z to the editor', async () => {
  const commits: number[] = []
  const { getByRole } = render(NumberField, {
    value: 3,
    onCommit: (v: number) => commits.push(v),
    ariaLabel: 'Scene length',
    blurOnEnter: true,
  })
  const field = getByRole('textbox') as HTMLInputElement
  field.focus()
  await fireEvent.input(field, { target: { value: '4' } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  expect(commits).toEqual([4])
  expect(document.activeElement).not.toBe(field)
})

// docs/spec/shell.md, UI consistency › Units inside number fields
it('artboard: a number field shows its unit inside and converts a typed unit', async () => {
  const commits: number[] = []
  const { container, getByRole } = render(NumberField, {
    value: 10,
    unit: 'px',
    label: 'W',
    command: 'toolbar.context.W',
    onCommit: (v: number) => commits.push(v),
  })
  const field = getByRole('textbox', { name: 'W' }) as HTMLInputElement
  const unit = container.querySelector('.gladoffice-unit')!
  expect(unit.textContent).toBe('px')
  expect(field.getAttribute('aria-describedby')).toBe(unit.id)
  expect(field.dataset.command).toBe('toolbar.context.W')
  expect(field.value).toBe('10')
  await fireEvent.input(field, { target: { value: '12pt' } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  expect(commits).toEqual([16])
})

it("a field's own reading of typed text wins: a deck's 24px is 12 pt", async () => {
  const commits: number[] = []
  const { getByRole } = render(NumberField, {
    value: 18,
    unit: 'pt',
    ariaLabel: 'Font size',
    parse: (text: string) => parseTextLength(text, true),
    onCommit: (v: number) => commits.push(v),
  })
  const field = getByRole('textbox', { name: 'Font size' }) as HTMLInputElement
  await fireEvent.input(field, { target: { value: '24px' } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  await fireEvent.input(field, { target: { value: '1in' } })
  await fireEvent.blur(field)
  await fireEvent.input(field, { target: { value: '20' } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  expect(commits).toEqual([12, 72, 20])
})

it('a number field without a unit draws none and refuses a typed unit', async () => {
  const commits: number[] = []
  const { container, getByRole } = render(NumberField, {
    value: 5,
    label: 'Seed',
    onCommit: (v: number) => commits.push(v),
  })
  expect(container.querySelector('.gladoffice-unit')).toBeNull()
  const field = getByRole('textbox', { name: 'Seed' }) as HTMLInputElement
  await fireEvent.input(field, { target: { value: '7px' } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  await fireEvent.input(field, { target: { value: '8' } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  expect(commits).toEqual([8])
})
