// SPDX-License-Identifier: Apache-2.0
// The shared Select (and LazySelect, which draws the closed field until Select is in) as the
// user drives it in unit tests (test helper, never exported): a click on the trigger opens the
// list, a click on a row picks it.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { loadSelect } from '@gladoffice/ui/svelte/LazySelect.svelte'

/** the open list's rows of the Select that `trigger()` finds (the list opens first) */
async function rows(trigger: () => HTMLElement): Promise<HTMLElement[]> {
  await loadSelect()
  flushSync()
  if (trigger().getAttribute('aria-expanded') !== 'true') await fireEvent.click(trigger())
  return waitFor(() => {
    const found = [
      ...(trigger().closest('.menu-select')?.querySelectorAll<HTMLElement>('[role="option"]') ??
        []),
    ]
    if (!found.length) throw new Error('the list is not open yet')
    return found
  })
}

/** picks the row with `value` in the Select that `trigger()` finds */
export async function pickOption(trigger: () => HTMLElement, value: string): Promise<void> {
  const row = (await rows(trigger)).find((r) => r.dataset.value === value)
  if (!row) throw new Error(`no option ${value}`)
  await fireEvent.click(row)
  flushSync()
}

/** the labels of the rows the list offers, in order; the list closes again */
export async function optionLabels(trigger: () => HTMLElement): Promise<string[]> {
  // the markup's own white space goes; a label's no-break spaces (an indented bone) stay
  const labels = (await rows(trigger)).map((row) =>
    row.textContent!.replace(/^[ \n\t]+|[ \n\t]+$/g, ''),
  )
  await fireEvent.click(trigger())
  flushSync()
  return labels
}
