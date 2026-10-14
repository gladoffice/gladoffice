// SPDX-License-Identifier: Apache-2.0
import { expect, type Locator } from '@playwright/test'
import { clickReachable, expectChromeRegion, expectReachable } from './mobile-reachability-helpers'

/** Check actual control geometry, including the visible labels of styled radios. */
export async function inspectPhoneDialog(dialog: Locator) {
  const inspect = async () => {
    await expectChromeRegion(dialog)
    const controls = dialog.locator(
      'button:enabled:visible, input:enabled:visible:not([type="hidden"]):not(.sr-only), select:enabled:visible, textarea:enabled:visible',
    )
    for (const control of await controls.all()) {
      const styled = await control.evaluate((element) => {
        const css = getComputedStyle(element)
        return element.matches('input') && (css.opacity === '0' || css.pointerEvents === 'none')
      })
      await expectReachable(styled ? control.locator('xpath=ancestor::label[1]') : control)
    }
  }
  await inspect()
  for (const tab of await dialog.getByRole('tab').all()) {
    await clickReachable(tab)
    await inspect()
  }
  expect(await dialog.evaluate((element) => element.scrollLeft)).toBe(0)
}

export async function dismissPhoneDialog(dialog: Locator, name = 'Cancel') {
  await clickReachable(dialog.getByRole('button', { name, exact: true }).last())
  await expect(dialog).toBeHidden()
}
