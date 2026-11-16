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

/** A recovery copy in the shell's database, as the shell keeps one for an unsaved tab. */
async function putRecoveryCopy(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('gladoffice-browser-v1')
        request.onupgradeneeded = () => {
          for (const store of ['files', 'handles', 'autosaves', 'settings'])
            if (!request.result.objectStoreNames.contains(store))
              request.result.createObjectStore(store)
        }
        request.onsuccess = () => {
          const transaction = request.result.transaction('autosaves', 'readwrite')
          transaction.objectStore('autosaves').put('unsaved draft', 'e2e-test-copy')
          transaction.oncomplete = () => {
            request.result.close()
            resolve()
          }
          transaction.onerror = () => reject(transaction.error)
        }
        request.onerror = () => reject(request.error)
      }),
  )
}

async function readRecoveryCopy(page: Page): Promise<string | undefined> {
  return page.evaluate(
    () =>
      new Promise<string | undefined>((resolve) => {
        const request = indexedDB.open('gladoffice-browser-v1')
        request.onupgradeneeded = () => request.transaction?.abort()
        request.onerror = () => resolve(undefined)
        request.onsuccess = () => {
          const db = request.result
          if (!db.objectStoreNames.contains('autosaves')) {
            db.close()
            resolve(undefined)
            return
          }
          const get = db.transaction('autosaves').objectStore('autosaves').get('e2e-test-copy')
          get.onsuccess = () => {
            db.close()
            resolve(get.result as string | undefined)
          }
          get.onerror = () => resolve(undefined)
        }
      }),
  )
}

async function openFromAbout(page: Page, name: string) {
  await page.locator('#about-button').click()
  const about = page.getByRole('dialog', { name: 'About GladOffice' })
  // a link to the dialog's address (docs/spec/shell.md, Install › Address)
  await about.getByRole('link', { name }).click()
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
      'All editors',
      'Open and save old formats (.doc .ppt .xls .odt …)',
      'Scanned-text recognition (OCR)',
      'Remove background',
      'Fonts, templates, image library, music library',
      'AI',
    ])
    // the marks are icons, labelled with their meaning
    const marks = table.locator('tr[data-row="ocr"] td')
    await expect(marks).toHaveText(['', '', ''])
    const offlineLabel = 'Works offline after install'
    const onUseLabel = 'Downloads on first use, then works offline'
    for (const [index, label] of [offlineLabel, offlineLabel, onUseLabel].entries()) {
      await expect(marks.nth(index).getByRole('img', { name: label })).toHaveAttribute(
        'title',
        label,
      )
      await expect(marks.nth(index).locator('svg')).toHaveAttribute('aria-hidden', 'true')
    }
    // every mark in the table and the legend shows its meaning as a tooltip
    const titles = await dialog
      .locator('td.install-mark > [title], .install-legend [title]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('title') ?? ''))
    expect(titles).toHaveLength((await table.locator('td.install-mark').count()) + 2)
    expect(titles.every((title) => title.trim() !== '')).toBe(true)
    await expect(marks.nth(0).locator('svg')).toHaveAttribute('data-icon', 'check')
    await expect(marks.nth(2).locator('svg')).toHaveAttribute('data-icon', 'cloudCheck')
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

  test('the Install dialog keeps its title and close button visible while its content scrolls', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 740, height: 360 })
    await mockPlan(page)
    const dialog = await openFromAbout(page, 'Install')
    const title = dialog.getByRole('heading', { name: 'Install GladOffice' })
    const close = dialog.getByRole('button', { name: 'Close' })
    const body = dialog.locator('.shell-dialog-body')
    // the content scrolls inside the dialog, under the heading row
    const sizes = await body.evaluate((node) => [node.scrollHeight, node.clientHeight])
    expect(sizes[0]).toBeGreaterThan(sizes[1]!)
    await body.evaluate((node) => node.scrollTo({ top: node.scrollHeight }))
    await expect(dialog.locator('.install-legend')).toBeInViewport()
    await expect(title).toBeInViewport()
    await expect(close).toBeInViewport()
    // the dialog itself does not scroll, and fits the screen
    expect(await dialog.evaluate((node) => node.scrollTop)).toBe(0)
    const box = (await dialog.boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(360)
    await close.click()
    await expect(dialog).toBeHidden()
  })

  test('clearing offline downloads keeps a recovery copy', async ({ page }) => {
    await mockPlan(page)
    await putRecoveryCopy(page)
    await page.evaluate(async () => {
      const cache = await caches.open('gladoffice-fonts')
      await cache.put('/fonts/test.woff2', new Response('x'.repeat(4096)))
      await caches.open('gladoffice-shell-test')
    })
    const dialog = await openFromAbout(page, 'Install')
    const storage = dialog.locator('#install-storage')
    await expect(storage).toContainText('Storage')
    await storage.locator('#install-clear-offline').click()
    await expect(storage.locator('#install-cleared')).toContainText('Freed about')
    const names = await page.evaluate(() => caches.keys())
    expect(names).not.toContain('gladoffice-fonts')
    expect(names).toContain('gladoffice-shell-test')
    expect(await readRecoveryCopy(page)).toBe('unsaved draft')
    // How to uninstall is for the installed app only
    await expect(dialog.locator('#install-uninstall')).toHaveCount(0)
  })

  test('clearing all data removes the recovery copy after the confirmation', async ({ page }) => {
    await mockPlan(page)
    await putRecoveryCopy(page)
    await page.evaluate(() => localStorage.setItem('gladoffice-test-marker', '1'))
    const dialog = await openFromAbout(page, 'Install')
    const clearAll = dialog.locator('#install-clear-all')
    // the danger style: the danger colour on the label and the border, no fill
    const style = await clearAll.evaluate((node) => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--danger)'
      document.body.append(probe)
      const danger = getComputedStyle(probe).color
      probe.remove()
      const own = getComputedStyle(node)
      return { danger, color: own.color, border: own.borderTopColor, fill: own.backgroundColor }
    })
    expect(style.color).toBe(style.danger)
    expect(style.border).toBe(style.danger)
    expect(style.fill).toBe('rgba(0, 0, 0, 0)')

    await clearAll.click()
    const confirm = dialog.locator('#install-clear-all-confirm')
    await expect(confirm).toContainText('Recovery copies of unsaved documents')
    await expect(confirm).toContainText('AI provider keys')
    await expect(confirm).toContainText('Files saved on your computer are not affected.')
    // nothing is gone before the confirmation
    expect(await readRecoveryCopy(page)).toBe('unsaved draft')
    await Promise.all([
      page.waitForEvent('load'),
      confirm.locator('#install-clear-all-confirm-button').click(),
    ])
    await expect(page.locator('#panels')).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('gladoffice-test-marker'))).toBeNull()
    expect(await readRecoveryCopy(page)).toBeUndefined()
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
    // the mode in use says Installed; the other web column switches to its mode
    await expect(dialog.getByText('GladOffice is installed on this device.')).toHaveCount(0)
    await expect(dialog.locator('#install-full, #install-light')).toHaveCount(0)
    await expect(dialog.locator('.install-actions td[data-column="light"]')).toHaveText('Installed')
    await expect(dialog.locator('#install-switch-light')).toHaveCount(0)
    // the installed app says how to uninstall it
    const uninstall = dialog.locator('#install-uninstall')
    await uninstall.locator('summary').click()
    await expect(uninstall).toContainText('A web app cannot remove itself')
    await expect(uninstall.locator('li')).toHaveCount(5)
    await dialog.getByRole('button', { name: 'Switch to full (about 90 MB)' }).click()
    await expect(dialog.locator('#install-done')).toBeVisible()
    await expect(dialog.locator('.install-actions td[data-column="full"]')).toHaveText('Installed')
    await dialog.getByRole('button', { name: 'Switch to light' }).click()
    await expect(dialog.locator('#install-done')).toHaveCount(0)
    await expect(dialog.locator('.install-actions td[data-column="light"]')).toHaveText('Installed')
    expect(await page.evaluate(() => localStorage.getItem('gladoffice-offline-mode'))).toBe('light')
  })

  test('the Home install hint opens the dialog and stays dismissed after a reload', async ({
    page,
  }) => {
    const hint = page.locator('#install-hint')
    await expect(hint).toBeVisible()
    await hint.getByRole('link', { name: 'How to install' }).click()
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

test.describe('install address', () => {
  test.use({ serviceWorkers: 'block' })

  test('the #/install address opens the Install dialog over Home from a cold load and closing it leaves Home', async ({
    page,
  }) => {
    await page.goto('/#/install')
    const dialog = page.getByRole('dialog', { name: 'Install GladOffice' })
    await expect(dialog).toBeVisible()
    await expect(page.locator('#home-panel')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/#\/home$/)
  })

  test("About's Install is a link to #/install and Back closes the dialog", async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('#panels')).toBeVisible()
    await page.locator('#about-button').click()
    const link = page.locator('#about-install')
    await expect(link).toHaveAttribute('href', '#/install')
    await link.click()
    const dialog = page.getByRole('dialog', { name: 'Install GladOffice' })
    await expect(dialog).toBeVisible()
    await expect(page).toHaveURL(/#\/install$/)
    await page.goBack()
    await expect(dialog).toBeHidden()
    await expect(page).not.toHaveURL(/#\/install$/)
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
