// SPDX-License-Identifier: Apache-2.0
// The shared Select (docs/spec/shell.md, Selects are our own) as the user drives it: a click on
// its trigger opens the list, a click on a row picks it. `trigger` is the Select's combobox,
// which carries the data-* attributes the native select had; its `value` is the chosen value.
import { flushSync } from 'svelte'
import { loadSelect } from '@gladoffice/ui/svelte/LazySelect.svelte'

// a LazySelect (a field of an opening) draws Select itself once it is loaded: load it now, so
// every field these tests drive is the full Select at once
await loadSelect()

/** the open list's rows (the list opens first) */
function rows(trigger: Element): HTMLElement[] {
  if (trigger.getAttribute('aria-expanded') !== 'true') (trigger as HTMLElement).click()
  flushSync()
  const list = trigger.closest('.menu-select')
  return [...(list?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
}

/** picks the row with this value, as a click on it */
export function pick(trigger: Element | null | undefined, value: string | number): void {
  if (!trigger) throw new Error('no Select trigger')
  const row = rows(trigger).find((r) => r.dataset.value === String(value))
  if (!row) throw new Error(`no option ${value}`)
  row.click()
  flushSync()
}

/** the rows the list offers, in order; the list closes again */
export function entries(
  trigger: Element | null | undefined,
): { value: string; label: string; disabled: boolean }[] {
  if (!trigger) throw new Error('no Select trigger')
  const found = rows(trigger).map((row) => ({
    value: row.dataset.value!,
    label: row.textContent!.trim(),
    disabled: (row as HTMLButtonElement).disabled,
  }))
  ;(trigger as HTMLElement).click()
  flushSync()
  return found
}
