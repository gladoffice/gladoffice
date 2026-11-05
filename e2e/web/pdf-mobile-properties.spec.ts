// SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { openPdf, samplePdf } from './pdf-helpers'
import {
  expectChromeRegion,
  expectReachable,
  saveMobileBytes,
  startMobile,
} from './mobile-reachability-helpers'

// Browser touchscreen protocol input, not synthetic DOM touch or a physical phone.
for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 400 },
]) {
  test.describe(`PDF Properties touch ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true })
    test('PDF phone Properties touch dismissal preserves the document viewport', async ({
      page,
    }, info) => {
      await startMobile(page, 'en', {
        'gladoffice-pdf-view-preferences': JSON.stringify({ sidebarWidth: 320 }),
      })
      const frame = await openPdf(page)
      const separator = frame.getByRole('separator', { name: 'Resize sidebar' })
      await expectReachable(separator)
      await separator.press('ArrowLeft')
      const preference = await frame
        .locator('html')
        .evaluate(() => localStorage.getItem('gladoffice-pdf-view-preferences'))
      // a narrow strip moves the tabs that do not fit into its "…" menu
      const edit = frame.getByTestId('tab-edit')
      if (await edit.isVisible()) {
        await expectReachable(edit)
        await edit.tap()
      } else {
        const more = frame.getByTestId('tab-more')
        await expectReachable(more)
        await more.tap()
        await frame.getByTestId('tab-more-edit').tap()
      }
      await expect(edit).toHaveAttribute('aria-selected', 'true')
      const properties = frame.getByTestId('properties-panel')
      const body = frame.getByTestId('properties-body')
      const toggle = frame.getByTestId('properties-toggle')
      await expectChromeRegion(properties)
      const workspace = (await frame.getByTestId('pdf-workspace').boundingBox())!
      expect((await properties.boundingBox())!.height).toBeLessThanOrEqual(
        workspace.height * 0.4 + 1,
      )
      const stage = frame.getByTestId('page-stage')
      await expectChromeRegion(stage, true)
      const box = (await stage.boundingBox())!
      expect(box.width).toBeGreaterThan(0)
      expect(box.height).toBeGreaterThan(0)
      await expectReachable(toggle)
      await toggle.evaluate((element) =>
        element.addEventListener(
          'pointerdown',
          (event) => {
            element.setAttribute('data-last-pointer-type', (event as PointerEvent).pointerType)
          },
          { once: true },
        ),
      )
      await toggle.tap()
      await expect(toggle).toHaveAttribute('data-last-pointer-type', 'touch')
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(body).toBeHidden()
      await toggle.focus()
      await toggle.press('Enter')
      await expect(body).toBeVisible()
      await toggle.press('Escape')
      await expect(body).toBeHidden()
      await expect(toggle).toBeFocused()
      await expectReachable(toggle)
      await toggle.tap()
      await expect(body).toBeVisible()
      expect(
        await frame
          .locator('html')
          .evaluate(() => localStorage.getItem('gladoffice-pdf-view-preferences')),
      ).toBe(preference)
      await toggle.tap()
      await page.setViewportSize({ width: 1280, height: 800 })
      await expect(body).toBeVisible()
      await expect(toggle).toBeHidden()
      expect((await properties.boundingBox())!.width).toBe(240)
      expect(await saveMobileBytes(page, frame, info, 'en', 'mobile-properties.pdf')).toEqual(
        await readFile(samplePdf),
      )
    })
  })
}
