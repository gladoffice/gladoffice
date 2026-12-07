// SPDX-License-Identifier: Apache-2.0
// The picker's script filter is the shared Select behind a LazySelect (docs/spec/fonts.md;
// MIGRATION-native-controls.md, Fields of an opening): the tests pick a script as the user
// does. A click before Select is in opens its list once it is.
import { fireEvent } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { vi } from 'vitest'

/** picks the script with this id (`SCRIPT_FILTERS`) in the open picker */
export async function pickScript(id: string): Promise<void> {
  const trigger = document.querySelector<HTMLElement>(
    '[role="combobox"][aria-label="Filter by script"]',
  )!
  await fireEvent.click(trigger)
  const row = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>(`[role="option"][data-value="${id}"]`)
    if (!found) throw new Error(`no script row ${id}`)
    return found
  })
  await fireEvent.click(row)
  flushSync()
}
