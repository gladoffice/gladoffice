// SPDX-License-Identifier: Apache-2.0
// The ribbon palette's More Colors (the shared MoreColors: colour square, hex field, Apply),
// whose square loads on first use.
import { flushSync } from 'svelte'
import { expect, vi } from 'vitest'

/** opens More Colors, types `hex` and returns the Apply button, not yet pressed */
export async function typeMoreColor(root: ParentNode, hex: string): Promise<HTMLButtonElement> {
  if (!root.querySelector('.gcp-hex')) {
    flushSync(() => root.querySelector<HTMLButtonElement>('.gcp-more')!.click())
    await vi.waitFor(() => {
      flushSync()
      expect(root.querySelector('.gcp-hex')).not.toBeNull()
    })
  }
  const field = root.querySelector<HTMLInputElement>('.gcp-hex')!
  flushSync(() => {
    field.value = hex
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return root.querySelector<HTMLButtonElement>('.gcp-apply')!
}

export async function pickMoreColor(root: ParentNode, hex: string): Promise<void> {
  const apply = await typeMoreColor(root, hex)
  flushSync(() => apply.click())
}
