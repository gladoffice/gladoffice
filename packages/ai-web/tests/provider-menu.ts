// SPDX-License-Identifier: Apache-2.0
// The Provider menu is the shared MenuSelect (docs/spec/shell.md, Long option labels are
// menus): the tests open it and pick an entry, as the user does. `trigger` is the menu's
// button, `#provider` in the panel's shadow root. The panel's other menus (`#acp-agent`,
// `#thinking`, `#instructions-editor`) are the same shared Select, driven the same way.
import { flushSync } from 'svelte'

function open(trigger: HTMLElement): ParentNode {
  if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click()
  flushSync()
  return trigger.getRootNode() as ParentNode
}

/** picks the entry with this value */
export function pickProvider(trigger: HTMLElement, value: string): void {
  const row = open(trigger).querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`)
  if (!row) throw new Error(`no provider entry ${value}`)
  row.click()
  flushSync()
}

/** the entries the menu offers, in order */
export function providerEntries(trigger: HTMLElement): { value: string; label: string }[] {
  const rows = [...open(trigger).querySelectorAll<HTMLElement>('[role="option"]')].map((row) => ({
    value: row.dataset.value!,
    label: row.textContent!.trim(),
  }))
  trigger.click()
  flushSync()
  return rows
}
