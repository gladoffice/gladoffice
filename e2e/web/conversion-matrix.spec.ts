// SPDX-License-Identifier: Apache-2.0
// The conversion matrix (docs/spec/conversions.md): every family of conversion from a real
// file, through the menu a user takes, its output read again independently
// (conversion-matrix/checks.ts: OOXML parts and, with xmllint, their schemas; PDF pages and
// text through pdf.js; EPUB layout and spine; picture sizes; CSV, JSON and text content)
// and, where the app opens that format, opened again in the app.
//
// The cases are data: conversion-matrix/index.ts joins the sections (office.ts, and a
// section per further worker). Cases through the office converter need a build made with
// GLADOFFICE_CONVERT_DIR and run one after another (each loads a LibreOffice module of
// tens of MB); slow cases (video, Design exports) run unless GLADOFFICE_MATRIX_QUICK is set.
import { test } from '@playwright/test'
import { converterManifest, fallbackFileApis } from './helpers'
import { reopen } from './conversion-matrix/actions'
import { checkOutput } from './conversion-matrix/checks'
import { sections } from './conversion-matrix/index'

test.describe.configure({ mode: 'default', timeout: 420_000 })

for (const [section, cases] of Object.entries(sections))
  test.describe(section, () => {
    for (const matrixCase of cases)
      test(
        matrixCase.name,
        { tag: matrixCase.converter ? '@converter' : matrixCase.slow ? '@slow' : [] },
        async ({ page, request, browserName }, info) => {
          // closing a page while its service worker installs can crash Chromium, so a case
          // that will skip never loads the app (docs/testing/e2e.md, Chromium service-worker crash)
          const limit = matrixCase.skipIn?.[browserName]
          test.skip(!!limit, limit)
          if (matrixCase.converter)
            test.skip(!(await converterManifest(request)), 'built without GLADOFFICE_CONVERT_DIR')
          test.skip(
            !!matrixCase.slow && !!process.env.GLADOFFICE_MATRIX_QUICK,
            'GLADOFFICE_MATRIX_QUICK leaves out the slow cases',
          )
          page.setDefaultTimeout(60_000)
          await fallbackFileApis(page)
          await page.goto('/')
          if (matrixCase.converter)
            test.skip(
              !(await page.evaluate(() => crossOriginIsolated)),
              'not cross-origin isolated',
            )
          // a known failure another line fixes: this test flags when that fix lands
          if (matrixCase.expectedFailure) test.fail(true, matrixCase.expectedFailure)
          const files = await matrixCase.run(page, info)
          const expected = [matrixCase.expect].flat()
          if (expected.length) test.expect(files.length).toBeGreaterThanOrEqual(expected.length)
          for (const [index, want] of expected.entries()) await checkOutput(files[index]!, want)
          if (matrixCase.reopen)
            await reopen(page, files[0]!, matrixCase.reopen.kind, matrixCase.reopen.text)
        },
      )
  })
