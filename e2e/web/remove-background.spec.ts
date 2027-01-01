// SPDX-License-Identifier: Apache-2.0
// Remove Background › One-click remove (docs/spec/editors.md, Remove Background): U²-Net
// small finds the subject in the browser, the background becomes transparent, Undo brings
// the picture back; the model and runtime are kept for offline use after the first time.
import { resolve } from 'node:path'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, repoRoot, savedSession } from './helpers'

test.setTimeout(180_000)
const SLOW = 120_000
const canvas = '[data-artboard-page]:not([data-page-thumb] *)'
// a jar on a plain background (CC0, the template pictures)
const PICTURE = resolve(repoRoot, 'packages/templates/assets/img/g31243-jar.webp')

async function designWithPicture(page: Page): Promise<FrameLocator> {
  await page.locator('.create-card.design').click()
  return addPicture(await editor(page, 'design'))
}

/** uploads the picture and puts it on the page (selected) */
async function addPicture(frame: FrameLocator): Promise<FrameLocator> {
  await frame.getByRole('button', { name: 'Uploads', exact: true }).first().click()
  const uploads = frame.locator('[aria-label="Uploads"]')
  await uploads.locator('[data-uploads-input]').setInputFiles(PICTURE)
  await uploads.locator('[role="button"][draggable="true"]').first().click()
  await expect(frame.locator(`${canvas} [data-el-type="image"] img`).last()).toBeVisible()
  return frame
}

/** alpha at the picture's four corners and its centre */
async function alphaOf(frame: FrameLocator) {
  return frame
    .locator(`${canvas} [data-el-type="image"] img`)
    .last()
    .evaluate(async (img: HTMLImageElement) => {
      const picture = new Image()
      picture.src = img.src
      await picture.decode()
      const c = document.createElement('canvas')
      c.width = picture.naturalWidth
      c.height = picture.naturalHeight
      const ctx = c.getContext('2d')!
      ctx.drawImage(picture, 0, 0)
      const at = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3]!
      const w = c.width - 1
      const h = c.height - 1
      return {
        corners: [at(2, 2), at(w - 2, 2), at(2, h - 2), at(w - 2, h - 2)],
        centre: at(w >> 1, h >> 1),
      }
    })
}

/**
 * Remove background with One-click remove, the default: from the picture's right-click
 * menu, or from the picture toolbar for the selected picture
 */
async function removeWithOneClick(frame: FrameLocator, from: 'menu' | 'toolbar' = 'menu') {
  if (from === 'menu') {
    await frame.locator(`${canvas} [data-el-type="image"]`).last().click({ button: 'right' })
    await frame.getByRole('menuitem', { name: 'Remove background' }).click()
  } else await frame.locator('[data-remove-background-open]').click()
  const dialog = frame.getByRole('dialog', { name: 'Remove background', exact: true })
  await expect(dialog.locator('[data-cutout-method="subject"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await expect(dialog.locator('[data-cutout-apply]')).toBeEnabled({ timeout: SLOW })
  await dialog.locator('[data-cutout-apply]').click()
  await expect(dialog).toHaveCount(0)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('one-click remove makes the background transparent and undo restores the picture', async ({
  page,
}) => {
  const frame = await designWithPicture(page)
  const picture = frame.locator(`${canvas} [data-el-type="image"] img`)
  const before = await picture.getAttribute('src')
  await removeWithOneClick(frame)
  await expect(picture).toHaveAttribute('src', /^data:image\/png;base64,/)
  const { corners, centre } = await alphaOf(frame)
  for (const a of corners) expect(a).toBeLessThan(255)
  expect(centre).toBe(255)
  await frame
    .locator(canvas)
    .first()
    .click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ControlOrMeta+z')
  await expect(picture).toHaveAttribute('src', before!)
})

test('one-click remove works offline after the first use', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'offline emulation of the worker: Chromium')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((done) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => done(), { once: true }),
      )
  })
  await removeWithOneClick(await designWithPicture(page))
  // the new design is in the session once its first recovery copy exists, which waits for
  // input to rest (docs/spec/quality.md, Recovery copies): a reload sooner has no tab to
  // bring back (build 25: 1 run in 3 reloaded with an empty session and showed Home)
  await expect
    .poll(async () => (await savedSession(page)).tabs.map((tab) => tab.kind), { timeout: SLOW })
    .toEqual(['design'])
  // a new visit with no connection: the shell, the editor and the cut-out from the caches
  await context.setOffline(true)
  try {
    await page.reload()
    // the design comes back in its tab; a new picture goes in, selected
    const frame = await addPicture(await editor(page, 'design'))
    // addPicture() is content with the restored picture; the count needs the new one too
    await expect(frame.locator(`${canvas} [data-el-type="image"] img`)).toHaveCount(2)
    const pictures = frame.locator(`${canvas} [data-el-type="image"] img[src^="data:image/webp"]`)
    const before = await pictures.count()
    await removeWithOneClick(frame, 'toolbar')
    await expect(pictures).toHaveCount(before - 1)
  } finally {
    await context.setOffline(false)
  }
})
