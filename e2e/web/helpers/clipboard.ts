// SPDX-License-Identifier: Apache-2.0
import { expect, type Page } from '@playwright/test'

/**
 * Keep the last text the page puts on the clipboard, for `copiedText`: Playwright's Linux WebKit
 * refuses `navigator.clipboard.readText()` even with the clipboard-read permission.
 */
export async function recordClipboardWrites(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const record = window as Window & { __copiedText?: string }
    const writeText = Clipboard.prototype.writeText
    Clipboard.prototype.writeText = async function (text: string) {
      await writeText.call(this, text)
      record.__copiedText = text
    }
    // copyText's fallback copies a selected text area
    document.addEventListener(
      'copy',
      (event) => {
        const area = event.target
        if (area instanceof HTMLTextAreaElement)
          record.__copiedText = area.value.slice(area.selectionStart, area.selectionEnd)
      },
      true,
    )
  })
}

export async function copiedText(page: Page): Promise<string | undefined> {
  // a persistent context (the extension's Chromium profiles) has no browser()
  if (page.context().browser()?.browserType().name() === 'webkit')
    return page.evaluate(() => (window as Window & { __copiedText?: string }).__copiedText)
  // the Windows clipboard holds text with CRLF line ends, and reads it back so
  const text = await page.evaluate(() => navigator.clipboard.readText())
  return text.replaceAll('\r\n', '\n')
}

/**
 * Headless Firefox's clipboard holds text and HTML only: a written PNG is dropped without an
 * error, where Firefox with a window keeps it (docs/testing/e2e.md, Firefox under Playwright).
 * There the page keeps the picture the browser accepted and gives it back to a read and to the
 * paste event of the real key press.
 */
export async function carryPictures(page: Page): Promise<void> {
  if (page.context().browser()?.browserType().name() !== 'firefox') return
  await page.addInitScript(() => {
    let picture: Blob | null = null
    const { read, write, writeText } = Clipboard.prototype
    Clipboard.prototype.write = async function (items) {
      await write.call(this, items)
      const item = items.find(({ types }) => types.includes('image/png'))
      picture = item ? await item.getType('image/png') : null
    }
    Clipboard.prototype.writeText = async function (text) {
      await writeText.call(this, text)
      picture = null
    }
    Clipboard.prototype.read = async function () {
      return picture ? [new ClipboardItem({ 'image/png': picture })] : read.call(this)
    }
    addEventListener(
      'paste',
      (event) => {
        if (!picture) return
        const data = new DataTransfer()
        data.items.add(new File([picture], 'image.png', { type: 'image/png' }))
        Object.defineProperty(event, 'clipboardData', { value: data })
      },
      true,
    )
  })
}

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
