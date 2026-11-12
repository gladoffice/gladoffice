// SPDX-License-Identifier: Apache-2.0
// The conversion matrix, viewers section (e2e/web/conversion-matrix/viewers.ts), run on its
// own until conversion-matrix.spec.ts joins the sections (conversion-matrix/index.ts); then
// this file goes. Slow cases (video) run unless GLADOFFICE_MATRIX_QUICK is set.
import { test } from '@playwright/test'
import { fallbackFileApis } from './helpers'
import { viewers } from './conversion-matrix/viewers'

test.describe.configure({ mode: 'default', timeout: 240_000 })

test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(60_000)
  await fallbackFileApis(page)
  await page.goto('/')
})

test.describe('viewers', () => {
  for (const matrixCase of viewers)
    test(matrixCase.name, { tag: matrixCase.slow ? '@slow' : [] }, async ({ page }, info) => {
      test.skip(
        !!matrixCase.slow && !!process.env.GLADOFFICE_MATRIX_QUICK,
        'GLADOFFICE_MATRIX_QUICK leaves out the slow cases',
      )
      await matrixCase.run(page, info)
    })
})
