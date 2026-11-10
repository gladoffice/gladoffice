// SPDX-License-Identifier: Apache-2.0
// Installing GladOffice (docs/spec/shell.md, Install). Chromium: the comparison, the
// desktop downloads, the browser's prompt or the reader's steps, and the full web app's
// offline download.
import { expect, test, type Page, type Route } from '@playwright/test'

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium install prompt')

const MB = 1024 * 1024
/** the build's plan, made small: three heavy files of 20, 10 and 10 MB over a 50 MB light install */
const plan = {
  light: 50 * MB,
  files: [
    { path: 'convert/writer.test/wasm.0.aaaa.gz', bytes: 20 * MB },
    { path: 'pdf/tessdata/test/eng.traineddata.gz', bytes: 10 * MB },
    { path: 'cutout/test/u2netp_fp16.onnx', bytes: 10 * MB },
  ],
}

/** Serve the plan and its files; the converter's piece waits until `release` is called. */
async function mockPlan(page: Page) {
  const requested: string[] = []
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/offline-plan.json', (route) => route.fulfill({ json: plan }))
  for (const { path, bytes } of plan.files)
    await page.route(`**/${path}`, async (route: Route) => {
      requested.push(path)
      if (path.startsWith('convert/')) await held
      await route.fulfill({ body: Buffer.alloc(bytes), contentType: 'application/octet-stream' })
    })
  return { requested, release }
}

/** Chromium's install prompt, as the browser would fire it */
async function offerPrompt(page: Page) {
  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: () => {
        ;(window as unknown as { prompted: number }).prompted =
          ((window as unknown as { prompted?: number }).prompted ?? 0) + 1
        return Promise.resolve()
      },
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    })
    window.dispatchEvent(event)
  })
}

async function openFromAbout(page: Page, name: string) {
  await page.locator('#about-button').click()
  const about = page.getByRole('dialog', { name: 'About GladOffice' })
  await about.getByRole('button', { name }).click()
  await expect(about).toBeHidden()
  const dialog = page.getByRole('dialog', { name: 'Install GladOffice' })
  await expect(dialog).toBeVisible()
  return dialog
}

test.describe('install', () => {
  test.use({
    serviceWorkers: 'block',
    // a Linux visitor: the client hints follow the user agent
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  })

  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('#panels')).toBeVisible()
  })

  test("the About dialog's Install opens the comparison with the reader's system first", async ({
    page,
  }) => {
    await mockPlan(page)
    const dialog = await openFromAbout(page, 'Install')
    const table = dialog.locator('#install-table')
    await expect(table.locator('thead th')).toHaveText([
      'Desktop app',
      'Web app · full',
      'Web app · light',
    ])
    // the phone app's column waits for a phone app
    await expect(table.getByText('Phone app')).toHaveCount(0)
    await expect(table.locator('tbody th')).toHaveText([
      'Download or install',
      '7 editors',
      'Open and save old formats (.doc .ppt .xls .odt …)',
      'Scanned-text recognition (OCR)',
      'Remove background',
      'Fonts, templates, picture library, music library',
      'AI',
    ])
    await expect(table.locator('tr[data-row="ocr"] td')).toHaveText([
      '✓Works offline after install',
      '✓Works offline after install',
      '○Downloads on first use, then works offline',
    ])
    await expect(table.locator('tr[data-row="ai"] td')).toHaveText('Needs internet')
    await expect(table.locator('tr[data-row="ai"] td')).toHaveAttribute('colspan', '3')
    await expect(dialog.locator('.install-legend')).toContainText('Works offline after install')

    // the reader's own system first; macOS comes in Beta
    const systems = await dialog
      .locator('.install-system')
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.system))
    expect(systems).toEqual(['linux', 'windows', 'macos'])
    const latest = 'https://github.com/gladoffice/gladoffice/releases/latest/download/'
    const appImage = dialog.getByRole('link', { name: 'Linux AppImage' })
    await expect(appImage).toHaveAttribute('href', `${latest}GladOffice-linux-x86_64.AppImage`)
    await expect(appImage).toHaveAttribute('target', '_blank')
    await expect(appImage).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(dialog.getByRole('link', { name: 'Linux .deb' })).toHaveAttribute(
      'href',
      `${latest}GladOffice-linux-amd64.deb`,
    )
    await expect(dialog.getByRole('link', { name: 'Windows' })).toHaveAttribute(
      'href',
      `${latest}GladOffice-windows-x64-setup.exe`,
    )
    await expect(dialog.getByRole('button', { name: /macOS/ })).toBeDisabled()
    await expect(dialog.getByRole('button', { name: /macOS/ })).toContainText('Coming in Beta')

    // the sizes come from the build's plan, rounded
    await expect(dialog.locator('#install-full')).toHaveText('Install (about 90 MB)')
    await expect(dialog.locator('#install-light')).toHaveText('Install (about 50 MB)')
  })

  test("without an install prompt the install buttons show the reader's steps", async ({
    page,
  }) => {
    const { requested } = await mockPlan(page)
    const dialog = await openFromAbout(page, 'Install')
    await expect(dialog.locator('#install-guide-mine')).toHaveCount(0)
    await dialog.locator('#install-full').click()
    await expect(dialog.locator('#install-guide-mine')).toHaveAttribute('data-guide', 'chrome')
    await expect(dialog.locator('#install-guide-mine')).toContainText('Install page as app')
    const others = dialog.locator('details.install-others')
    await expect(others.getByText('Safari on a Mac')).toBeHidden()
    await others.locator('summary').click()
    await expect(others.locator('dt')).toHaveCount(8)
    // the choice waits for the installed app: nothing is downloaded in the tab
    expect(await page.evaluate(() => localStorage.getItem('gladoffice-offline-mode'))).toBe('full')
    await page.waitForTimeout(500)
    expect(requested).toEqual([])
  })

  test('the full web app downloads every feature with progress and Cancel', async ({ page }) => {
    const { requested, release } = await mockPlan(page)
    const dialog = await openFromAbout(page, 'Install')
    await offerPrompt(page)
    await dialog.locator('#install-full').click()
    // the prompt was accepted: the download runs in this window, with progress
    const progress = dialog.locator('#install-progress')
    await expect(progress).toBeVisible()
    await expect(progress).toContainText('Downloading features for offline use')
    await expect.poll(() => requested.length).toBe(plan.files.length)
    await expect(progress.locator('progress')).toHaveAttribute('max', String(40 * MB))
    await expect
      .poll(async () => Number(await progress.locator('progress').getAttribute('value')))
      .toBe(20 * MB)

    // Cancel stops it and goes back to light
    await progress.getByRole('button', { name: 'Cancel' }).click()
    await expect(progress).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('gladoffice-offline-mode'))).toBe('light')

    // full again, from a new prompt: the converter's piece arrives and it is done
    release()
    await offerPrompt(page)
    await dialog.locator('#install-full').click()
    await expect(dialog.locator('#install-done')).toHaveText('✓ Everything here works offline.')
    expect(await page.evaluate(() => localStorage.getItem('gladoffice-offline-mode'))).toBe('full')
    expect(await page.evaluate(() => (window as unknown as { prompted: number }).prompted)).toBe(2)
  })

  test('the installed app shows the full and light switch', async ({ page }) => {
    const { release } = await mockPlan(page)
    release()
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
    await expect(page.locator('#install-hint')).toHaveCount(0)
    const dialog = await openFromAbout(page, 'Offline use')
    await expect(dialog.locator('#install-installed')).toHaveText(
      'GladOffice is installed on this device.',
    )
    const full = dialog.getByRole('radio', { name: 'Web app · full' })
    const light = dialog.getByRole('radio', { name: 'Web app · light' })
    await expect(light).toBeChecked()
    await expect(dialog.locator('#install-full')).toHaveCount(0)
    await full.check()
    await expect(dialog.locator('#install-done')).toBeVisible()
    await light.check()
    await expect(dialog.locator('#install-done')).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('gladoffice-offline-mode'))).toBe('light')
  })

  test('the Home install hint opens the dialog and stays dismissed after a reload', async ({
    page,
  }) => {
    const hint = page.locator('#install-hint')
    await expect(hint).toBeVisible()
    await hint.getByRole('button', { name: 'How to install' }).click()
    const dialog = page.getByRole('dialog', { name: 'Install GladOffice' })
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    await hint.getByRole('button', { name: 'Hide this tip' }).click()
    await expect(hint).toHaveCount(0)
    await page.reload()
    await expect(page.locator('#panels')).toBeVisible()
    await expect(page.locator('.create-card').first()).toBeVisible()
    await expect(hint).toHaveCount(0)
    // the palette still offers the dialog
    await page.keyboard.press('Control+k')
    await page.keyboard.type('Install GladOffice')
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
  })
})

test.describe('install in Safari', () => {
  test.use({
    serviceWorkers: 'block',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  })

  test("without an install prompt the install buttons show the reader's steps (Safari emulated)", async ({
    page,
  }) => {
    // Safari has no client hints
    await page.addInitScript(() =>
      Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined }),
    )
    await page.goto('/')
    await expect(page.locator('#panels')).toBeVisible()
    const dialog = await openFromAbout(page, 'Install')
    // a Mac visitor gets macOS first, still "Coming in Beta"
    await expect(dialog.locator('.install-system').first()).toHaveAttribute('data-system', 'macos')
    await dialog.locator('#install-light').click()
    await expect(dialog.locator('#install-guide-mine')).toHaveAttribute('data-guide', 'safariMac')
    await expect(dialog.locator('#install-guide-mine')).toContainText('Add to Dock')
  })
})
