// SPDX-License-Identifier: Apache-2.0
// The shared Select in the music tests (docs/spec/shell.md, Selects are our own): its list
// opened and a row picked, as the user does; `trigger` is its combobox button.
import { flushSync } from 'svelte'

/** picks the row whose value is `value` */
export function pick(trigger: HTMLElement, value: string): void {
  if (trigger.getAttribute('aria-expanded') !== 'true') flushSync(() => trigger.click())
  const row = trigger
    .closest('.menu-select')!
    .querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`)
  if (!row) throw new Error(`no row ${value}`)
  flushSync(() => row.click())
}

/** the rows the list offers (opened and closed again), value and label */
export function entries(trigger: HTMLElement): { value: string; label: string }[] {
  flushSync(() => trigger.click())
  const rows = [
    ...trigger.closest('.menu-select')!.querySelectorAll<HTMLElement>('[role="option"]'),
  ].map((row) => ({ value: row.dataset.value!, label: row.textContent!.trim() }))
  flushSync(() => trigger.click())
  return rows
}
