// SPDX-License-Identifier: Apache-2.0
// The ribbon palette's More Colors (the shared MoreColors: colour square, hex field, Apply),
// whose square loads on first use.
import { flushSync } from 'svelte'
import { expect, vi } from 'vitest'

/** opens More Colors, types `hex` and returns the Apply button, not yet pressed */
export async function typeMoreColor(root: ParentNode, hex: string): Promise<HTMLButtonElement> {
  if (!root.querySelector('.gcp-hex')) {
    // the row and the square's parts load on first use and compile on first import, which
    // under load outlasts a short wait
    await Promise.all([
      import('@gladoffice/ui/svelte/MoreColors.svelte'),
      import('@gladoffice/ui/svelte/HsvPicker.svelte'),
      import('@gladoffice/ui/svelte/HexField.svelte'),
    ])
    const more = await vi.waitFor(() => {
      flushSync()
      const row = root.querySelector<HTMLButtonElement>('.gcp-more')
      expect(row).not.toBeNull()
      return row!
    })
    flushSync(() => more.click())
    await vi.waitFor(
      () => {
        flushSync()
        expect(root.querySelector('.gcp-hex')).not.toBeNull()
      },
      { timeout: 5000 },
    )
  }
  const field = root.querySelector<HTMLInputElement>('.gcp-hex')!
  flushSync(() => {
    field.value = hex
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return root.querySelector<HTMLButtonElement>('.gcp-apply')!
}

/** opens the palette of the colour field labelled `label` (the shared ColorDropdown) */
export async function openColorWell(root: ParentNode, label: string): Promise<void> {
  await import('@gladoffice/ui/svelte/ColorPicker.svelte')
  flushSync(() =>
    root.querySelector<HTMLButtonElement>(`.color-well[aria-label="${label}"]`)!.click(),
  )
  await vi.waitFor(
    () => {
      flushSync()
      expect(root.querySelector('.gcp-palette')).not.toBeNull()
    },
    { timeout: 5000 },
  )
}

export async function pickMoreColor(root: ParentNode, hex: string): Promise<void> {
  const apply = await typeMoreColor(root, hex)
  flushSync(() => apply.click())
}
