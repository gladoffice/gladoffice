// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { render } from '@testing-library/svelte'
import { expect, it } from 'vitest'
import NumberField from './NumberField.svelte'

it('a field named by a row heading has that accessible name', () => {
  const { getByRole } = render(NumberField, { value: 12, onCommit: () => {}, ariaLabel: 'Gap' })
  expect(getByRole('textbox', { name: 'Gap' })).toBeTruthy()
})
