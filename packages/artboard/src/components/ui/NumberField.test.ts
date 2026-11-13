// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/svelte'
import { expect, it } from 'vitest'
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
    ariaLabel: 'Scene length (s)',
    blurOnEnter: true,
  })
  const field = getByRole('textbox') as HTMLInputElement
  field.focus()
  await fireEvent.input(field, { target: { value: '4' } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  expect(commits).toEqual([4])
  expect(document.activeElement).not.toBe(field)
})
