// SPDX-License-Identifier: Apache-2.0
// The shared colour field (@gladoffice/ui ColorDropdown): a colour is typed into More Colors'
// hex field, and the well shows the colour as its background.
import { expect, type Locator } from '@playwright/test'

/** opens the well's palette, types `hex` into More Colors, closes it and leaves the well */
export async function pickColor(well: Locator, hex: string): Promise<void> {
  const field = well.locator('xpath=..')
  await well.click()
  await field.locator('.gcp-more').click()
  await field.locator('.gcp-hex').fill(hex)
  await well.click()
  await expect(field.locator('.gcp-palette')).toHaveCount(0)
  // Chromium leaves the caret in the well after blur(), and a Ctrl+C, X or V with the focus
  // on the page targets the caret's element: the well, a typing place the editors leave alone
  await well.evaluate((node) => {
    ;(node as HTMLElement).blur()
    node.ownerDocument.getSelection()?.removeAllRanges()
  })
}

/** the well shows `hex` (#rrggbb) */
export async function expectWellColor(well: Locator, hex: string): Promise<void> {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  await expect(well).toHaveCSS('background-color', `rgb(${r}, ${g}, ${b})`)
}
