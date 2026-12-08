// SPDX-License-Identifier: Apache-2.0
// The editor's colour fields are the shared ColorDropdown (docs/spec/shell.md, Colours are the
// shared picker): the tests open one by its well and pick a palette swatch, as the user does.
import { flushSync } from 'svelte'
import { vi } from 'vitest'

/** picks the standard colour named `name` (e.g. 'Red', #ff0000); `well` is the field's well */
export async function pickColour(well: Element, name: string): Promise<void> {
  ;(well as HTMLButtonElement).click()
  flushSync()
  const field = well.closest('.menu-select')!
  // the palette loads on first open
  const swatch = await vi.waitFor(() => {
    flushSync()
    const row = field.querySelectorAll<HTMLButtonElement>('.gcp-standard-row .gcp-swatch')
    const found = [...row].find((cell) => cell.getAttribute('aria-label') === name)
    if (!found) throw new Error(`no swatch ${name}`)
    return found
  })
  swatch.click()
  flushSync()
}

/** the colour a field's well shows, as #rrggbb */
export function wellColour(well: Element): string {
  const [r, g, b] = ((well as HTMLElement).style.background.match(/\d+/g) ?? []).map(Number)
  return `#${[r, g, b].map((c) => (c ?? 0).toString(16).padStart(2, '0')).join('')}`
}
