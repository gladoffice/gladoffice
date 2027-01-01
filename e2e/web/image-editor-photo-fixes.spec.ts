// SPDX-License-Identifier: Apache-2.0
// Filter › Blur Background… and Remove Scratches & Dust… (docs/spec/image-editor.md, Blur
// Background and Remove Scratches & Dust): each dialog previews on the canvas, OK is one undo
// step, and undo takes it back. Chromium only: Blur Background runs the cut-out model, slow on
// the other engines' WebAssembly in CI.
import { writeFileSync } from 'node:fs'
import { expect, test, type Locator } from '@playwright/test'
import {
  AI_FILL_MODEL,
  editor,
  fallbackFileApis,
  JAR_PHOTO,
  openFile,
  shipsAiFill,
} from './helpers'

test.slow()
const SLOW = 120_000

test.beforeEach(async ({ page }) => {
  test.skip(test.info().project.name !== 'chromium', 'the photo fixes are checked on Chromium only')
  await fallbackFileApis(page)
})

/** the pixels of the 9 × 9 square in the middle of the editor's canvas, as [r, g, b] */
function middle(canvas: Locator): Promise<[number, number, number][]> {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    const x = Math.floor(c.width / 2) - 4
    const y = Math.floor(c.height / 2) - 4
    const d = c.getContext('2d')!.getImageData(x, y, 9, 9).data
    const out: [number, number, number][] = []
    for (let i = 0; i < d.length; i += 4) out.push([d[i]!, d[i + 1]!, d[i + 2]!])
    return out
  })
}

/** the darkest red value in the middle of the canvas */
const darkest = async (canvas: Locator) => Math.min(...(await middle(canvas)).map(([r]) => r))
/** whether the middle of the canvas has a red pixel (Show the mask) */
const hasRed = async (canvas: Locator) =>
  (await middle(canvas)).some(([r, g, b]) => r > 200 && g < 80 && b < 80)

/** a sum over the whole canvas, to tell one picture from another */
function signature(canvas: Locator): Promise<number> {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += d[i]! + 3 * d[i + 1]! + 7 * d[i + 2]!
    return sum
  })
}

test('blur background finds the subject, previews, applies as one undo step', async ({ page }) => {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  await openFile(page, JAR_PHOTO)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('jar')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(root.locator('.pe-status')).toContainText('512 × 512')
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open'])
  await expect.poll(() => signature(canvas)).toBeGreaterThan(0)
  const before = await signature(canvas)

  // the cut-out model finds the jar (downloading on first use), then the dialog opens
  await root.locator('[data-pe-filter-menu]').click()
  await expect(root.locator('[data-pe-command-blurBackground]')).toHaveText(/Blur Background…/)
  await root.locator('[data-pe-command-blurBackground]').click()
  const dialog = root.locator('[data-pe-dialog]')
  await expect(dialog.locator('[data-pe-filter-field="blur"]')).toBeVisible({ timeout: SLOW })
  await expect(dialog.locator('[data-pe-filter-field="blur"]')).toHaveValue('20')
  // the background is plain, so the preview shows on the subject: Blur the subject instead
  await dialog.locator('[data-pe-filter-field="blurSubject"]').check()
  await expect.poll(() => signature(canvas), { timeout: SLOW }).not.toBe(before)
  await expect(history.getByRole('button')).toHaveText(['Open'])

  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(dialog).toHaveCount(0)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Blur Background'], {
    timeout: SLOW,
  })
  const after = await signature(canvas)
  expect(after).not.toBe(before)

  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => signature(canvas)).toBe(before)
})

test('replace sky finds the sky in its worker, previews a sky and applies it as one undo step', async ({
  page,
}, info) => {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  // a blue sky down to below the middle, brown land under it
  const png = await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 480, height: 320 })
    const g = c.getContext('2d')!
    const sky = g.createLinearGradient(0, 0, 0, 220)
    sky.addColorStop(0, '#6ea5eb')
    sky.addColorStop(1, '#b4d2f0')
    g.fillStyle = sky
    g.fillRect(0, 0, 480, 220)
    for (let x = 0; x < 480; x += 4)
      for (let y = 220; y < 320; y += 4) {
        g.fillStyle = `rgb(${80 + ((x * 7 + y * 5) % 50)}, 70, 40)`
        g.fillRect(x, y, 4, 4)
      }
    return c.toDataURL('image/png').split(',')[1]!
  })
  const path = info.outputPath('view.png')
  writeFileSync(path, Buffer.from(png, 'base64'))
  await openFile(page, path)
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(root.locator('.pe-status')).toContainText('480 × 320')
  await expect.poll(() => darkest(canvas)).toBeGreaterThan(100)
  const before = await signature(canvas)

  const worker = page.waitForEvent('worker', (w) => /filter\.worker/.test(w.url()))
  await root.locator('[data-pe-filter-menu]').click()
  await root.locator('[data-pe-command-replaceSky]').click()
  await worker
  const dialog = root.locator('[data-pe-dialog]')
  await expect(dialog.locator('[data-pe-sky="clouds"]')).toHaveAttribute('aria-pressed', 'true', {
    timeout: SLOW,
  })
  // a tile holds its picture, and the chosen one is framed
  const tile = (await dialog.locator('[data-pe-sky="sunset"]').boundingBox())!
  const picture = (await dialog.locator('[data-pe-sky="sunset"] canvas').boundingBox())!
  expect(picture.y).toBeGreaterThan(tile.y)
  expect(picture.y + picture.height).toBeLessThan(tile.y + tile.height)
  await dialog.locator('[data-pe-sky="sunset"]').click()
  // the sunset is redder than blue
  await expect
    .poll(async () => (await middle(canvas)).every(([r, , b]) => r > b), { timeout: SLOW })
    .toBe(true)
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open'])

  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(dialog).toHaveCount(0)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Replace Sky'], { timeout: SLOW })
  expect((await middle(canvas)).every(([r, , b]) => r > b)).toBe(true)

  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => signature(canvas)).toBe(before)
})

test('remove scratches previews, shows the mask in the preview only and applies as one undo step', async ({
  page,
}) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => darkest(canvas)).toBe(255)

  // a thin black scratch across the middle of the white picture
  await root.locator('[data-pe-size]').fill('4')
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 12 })
  await page.mouse.up()
  await expect.poll(() => darkest(canvas)).toBeLessThan(100)
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush'])

  // Filter › Remove Scratches & Dust…: the preview fills the scratch
  await root.locator('[data-pe-filter-menu]').click()
  await expect(root.locator('[data-pe-command-removeScratches]')).toHaveText(
    /Remove Scratches & Dust…/,
  )
  await root.locator('[data-pe-command-removeScratches]').click()
  const dialog = root.locator('[data-pe-dialog]')
  await expect(dialog.locator('[data-pe-filter-field="maxSize"]')).toBeVisible()
  await expect.poll(() => darkest(canvas), { timeout: SLOW }).toBeGreaterThan(200)

  // Show the mask: the found pixels turn red, in the preview only
  await dialog.locator('[data-pe-filter-field="showMask"]').check()
  await expect.poll(() => hasRed(canvas), { timeout: SLOW }).toBe(true)
  await expect(history.getByRole('button')).toHaveText(['Open', 'Brush'])

  // OK treats Show the mask as off: one step, the scratch filled, nothing red; a build with the
  // inpaint pack fills it with the Smart fill model, from our own origin, and one without it
  // (the push tier's) with the plain fill
  const model: string[] = []
  page.context().on('request', (request) => {
    if (request.url().endsWith(`/${AI_FILL_MODEL}`)) model.push(request.url())
  })
  await dialog.locator('[data-pe-adjust-ok]').click()
  await expect(dialog).toHaveCount(0)
  await expect(history.getByRole('button')).toHaveText(
    ['Open', 'Brush', 'Remove Scratches & Dust'],
    { timeout: SLOW },
  )
  // the preview's red stays until the step is drawn, and its red channel is over 200 too
  await expect.poll(() => hasRed(canvas)).toBe(false)
  await expect.poll(() => darkest(canvas)).toBeGreaterThan(200)
  expect(model.length > 0).toBe(shipsAiFill())
  expect(model.every((url) => url.startsWith(`${new URL(page.url()).origin}/cutout/`))).toBe(true)

  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => darkest(canvas)).toBeLessThan(100)
})
