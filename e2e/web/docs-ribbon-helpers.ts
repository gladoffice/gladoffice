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

export async function clickRibbonButton(frame: FrameLocator, name: string) {
  const button = frame.getByRole('button', { name, exact: true, includeHidden: true })
  await revealRibbonControl(frame, button)
  await button.click()
}
