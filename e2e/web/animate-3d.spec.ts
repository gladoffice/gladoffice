// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { createDocument, createShape } from '@gladoffice/artboard/utils/factory'
import { GLAD_MIME, gladBytes } from './glad-file'
import { dropFile, editor, fallbackFileApis } from './helpers'

test('Turn, Depth and Hinge edit a 3D entrance and undo', async ({ page }) => {
  const doc = createDocument({ name: '3D entrance', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages[0]!.elements = [
    createShape({
      id: 'card',
      x: 480,
      y: 240,
      width: 600,
      height: 400,
      animation: {
        effect: 'keyframes',
        duration: 920,
        trigger: 'auto',
        order: 0,
        delay: 0,
        params: {
          origin: '50 100',
          kf: JSON.stringify([
            { offset: 0, rx: 62, perspective: 1550, scale: 0.797, y: -33.9, opacity: 0 },
            { offset: 0.5, rx: 20, perspective: 1550, scale: 0.92, y: -26.3, opacity: 1 },
            { offset: 1, rx: 0, perspective: 1550, scale: 1, y: 0, opacity: 1 },
          ]),
        },
      },
    }),
  ]
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'entrance.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'slides')
  await frame.locator('.artboard-viewport [data-el-id="card"]').click()
  await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
  const panel = frame.locator('[data-animate-selection]')
  await expect(panel.locator('[data-effects] li')).toContainText('Entrance: 3D turn')
  const params = panel.locator('[data-motion-params="keyframes"]')
  const turn = params.locator('[data-param="turn"]')
  const depth = params.locator('[data-param="depth"]')
  const hinge = params.locator('[data-param="hinge"] [role="combobox"]')
  await expect(turn).toContainText('62 °')
  await expect(depth).toContainText('1550 px')
  await expect(hinge).toHaveAttribute('value', '50 100')

  await turn.locator('input[type="range"]').fill('30')
  await expect(turn).toContainText('30 °')
  await depth.locator('input[type="range"]').fill('800')
  await expect(depth).toContainText('800 px')
  await hinge.click()
  await params.getByRole('option', { name: 'Top', exact: true }).click()
  await expect(hinge).toHaveAttribute('value', '50 0')

  await panel.locator('[data-trigger] .stack-label').click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(hinge).toHaveAttribute('value', '50 100')
  await expect(depth).toContainText('800 px')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(depth).toContainText('1550 px')
  await expect(turn).toContainText('30 °')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(turn).toContainText('62 °')
})
