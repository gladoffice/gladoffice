// SPDX-License-Identifier: Apache-2.0
// The prompt box's and the browser's fields are the shared Select (docs/spec/shell.md, Selects
// are our own): the tests open its list and pick a row, as the reader does.
import { fireEvent } from '@testing-library/svelte'

const rows = (trigger: HTMLElement) => [
  ...trigger.closest('.menu-select')!.querySelectorAll<HTMLElement>('[role="option"]'),
]

export async function pick(trigger: HTMLElement, value: string): Promise<void> {
  if (trigger.getAttribute('aria-expanded') !== 'true') await fireEvent.click(trigger)
  const row = rows(trigger).find((option) => option.dataset.value === value)
  if (!row) throw new Error(`no row ${value}`)
  await fireEvent.click(row)
}

/** the rows the list offers (opened and closed again) */
export async function entries(
  trigger: HTMLElement,
): Promise<{ value: string; label: string; lang: string | null }[]> {
  await fireEvent.click(trigger)
  const found = rows(trigger).map((row) => ({
    value: row.dataset.value!,
    label: row.textContent!.trim(),
    lang: row.getAttribute('lang'),
  }))
  await fireEvent.click(trigger)
  return found
}
