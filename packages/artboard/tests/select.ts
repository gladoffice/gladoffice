// SPDX-License-Identifier: Apache-2.0
// The editor's selects are the shared Select (docs/spec/shell.md, Selects are our own): the
// tests open one by its combobox trigger and pick a row, as the user does.
import { flushSync } from 'svelte'

/** picks the row with this value; `trigger` is the Select's `[role="combobox"]` */
export function pick(trigger: Element, value: string): void {
  const button = trigger as HTMLButtonElement
  if (button.getAttribute('aria-expanded') !== 'true') button.click()
  flushSync()
  const root = button.getRootNode() as ParentNode
  const row = [...root.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (option) => option.dataset.value === value,
  )
  if (!row) throw new Error(`no option ${value}`)
  row.click()
  flushSync()
}

/** the rows the Select offers, opened and closed again */
export function rows(trigger: Element): { value: string; label: string; disabled: boolean }[] {
  const button = trigger as HTMLButtonElement
  button.click()
  flushSync()
  const root = button.getRootNode() as ParentNode
  const found = [...root.querySelectorAll<HTMLButtonElement>('[role="option"]')].map((row) => ({
    value: row.dataset.value!,
    label: row.textContent!.trim(),
    disabled: row.disabled || row.getAttribute('aria-disabled') === 'true',
  }))
  button.click()
  flushSync()
  return found
}

/** what the closed Select shows */
export const shown = (trigger: Element): string =>
  trigger.querySelector('.menu-select-value')?.textContent?.trim() ?? ''
