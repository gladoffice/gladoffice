// SPDX-License-Identifier: Apache-2.0
import { expect, type Page } from '@playwright/test'

/** Whether this browser build's own clipboard carries HTML from a copy to a paste. */
export async function clipboardCarriesHtml(page: Page): Promise<boolean> {
  const probe = await page.context().newPage()
  try {
    await probe.route('http://clipboard-probe.test/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><div contenteditable="true"><p id="a">Probe</p><p id="b">x</p></div>',
      }),
    )
    await probe.goto('http://clipboard-probe.test/')
    await probe.evaluate(() => {
      document.addEventListener('copy', (event) => {
        event.preventDefault()
        event.clipboardData?.setData('text/html', '<b>Probe</b>')
        event.clipboardData?.setData('text/plain', 'Probe')
      })
      document.addEventListener('paste', (event) => {
        event.preventDefault()
        document.body.dataset.html = event.clipboardData?.getData('text/html') ?? ''
      })
    })
    await probe.locator('#a').click()
    await probe.keyboard.press('ControlOrMeta+c')
    await probe.locator('#b').click()
    await probe.keyboard.press('ControlOrMeta+v')
    await expect(probe.locator('body')).toHaveAttribute('data-html')
    return (await probe.locator('body').getAttribute('data-html'))!.includes('<b>')
  } finally {
    await probe.close()
  }
}
