// SPDX-License-Identifier: Apache-2.0
import { expect, type FrameLocator, type Locator } from '@playwright/test'

/** Pass a locator that also matches its retained control while the group is hidden. */
export async function revealRibbonControl(frame: FrameLocator, control: Locator) {
  // Native ribbon groups fold at ordinary desktop widths as well as on phones.
  const foldedGroup = await control.evaluate(
    (element) => element.closest('.docs-ribbon-group-folded:not(.docs-ribbon-group-open)')?.id,
  )
  if (foldedGroup) {
    const launcher = frame.locator(
      `[data-ribbon-fold][aria-controls=${JSON.stringify(foldedGroup)}]`,
    )
    await launcher.click()
    await expect(launcher).toHaveAttribute('aria-expanded', 'true')
  }
  await expect(control).toBeVisible()
}

/**
 * Selects a ribbon tab of a document just opened. A notice strip (the missing fonts') arrives a
 * moment after the document and moves the ribbon down, so a press aimed before it lands beside
 * the tab: it is pressed again until the tab is the selected one. A tab shown already is not
 * pressed, as that collapses the ribbon.
 */
export async function openRibbonTab(frame: FrameLocator, tab: string) {
  const button = frame.locator(`[data-ribbon-tab="${tab}"]`)
  const shown = frame.locator(
    `.docs-ribbon:not(.ribbon-collapsed) [data-ribbon-tab="${tab}"][aria-selected="true"]`,
  )
  await expect(button).toBeVisible({ timeout: 30_000 })
  await expect(async () => {
    if (await shown.count()) return
    await button.click({ timeout: 3_000 })
    await expect(button).toHaveAttribute('aria-selected', 'true', { timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
}

export async function clickRibbonButton(frame: FrameLocator, name: string) {
  const button = frame.getByRole('button', { name, exact: true, includeHidden: true })
  await revealRibbonControl(frame, button)
  await button.click()
}
