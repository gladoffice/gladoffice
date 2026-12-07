// SPDX-License-Identifier: Apache-2.0
// The shared Select (@gladoffice/ui/svelte/Select.svelte) as the user drives it: open the
// combobox trigger, then click the row with the value (MIGRATION-native-controls.md, Tests).
import { flushSync } from 'svelte'

/** picks the option with `value` from the Select whose trigger this is; flushed on return */
export function pickOption(trigger: HTMLElement, value: string): void {
  if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click()
  flushSync()
  const root = trigger.closest('.menu-select') ?? trigger.ownerDocument
  const row = root.querySelector<HTMLElement>(
    `[role="option"][data-value=${JSON.stringify(value)}]`,
  )
  if (!row) throw new Error(`no option ${value}`)
  row.click()
  flushSync()
}
