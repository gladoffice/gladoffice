// SPDX-License-Identifier: Apache-2.0
// PowerPoint variants (docs/spec/architecture.md, File formats): a .pptm keeps its
// macros and its type when edited and saved; a .potx opens as a new presentation.
import { expect, test } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  editor,
  fallbackFileApis,
  fileMenuItem,
  openFile,
  pickMenu,
  repoRoot,
  saveDownload,
} from './helpers'

const PRESENTATION =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'

async function variant(
  path: string,
  mainType: string,
  extra: Record<string, Uint8Array> = {},
): Promise<string> {
  const parts = unzipSync(
    new Uint8Array(await readFile(resolve(repoRoot, 'fixtures/blank/blank.pptx'))),
  )
  let types = strFromU8(parts['[Content_Types].xml']!).replace(PRESENTATION, mainType)
  if (extra['ppt/vbaProject.bin']) {
    types = types.replace(
      '</Types>',
      '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>',
    )
    const rels = 'ppt/_rels/presentation.xml.rels'
    parts[rels] = strToU8(
      strFromU8(parts[rels]!).replace(
        '</Relationships>',
        '<Relationship Id="rIdVba" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>',
      ),
    )
  }
  parts['[Content_Types].xml'] = strToU8(types)
  await writeFile(path, zipSync({ ...parts, ...extra }))
  return path
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a pptm keeps its macros and its type when edited', async ({ page }, testInfo) => {
  const vba = new Uint8Array([0xcc, 0x61, 0x00, 0x01, 0x02])
  const path = await variant(
    testInfo.outputPath('Macros.pptm'),
    'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
    { 'ppt/vbaProject.bin': vba },
  )
  await openFile(page, path)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-table]').click()
  const saved = await saveDownload(page, testInfo, 'saved.pptm')
  expect(saved.download.suggestedFilename()).toBe('Macros.pptm')
  const zip = unzipSync(new Uint8Array(saved.bytes))
  expect(Array.from(zip['ppt/vbaProject.bin']!)).toEqual(Array.from(vba))
  expect(strFromU8(zip['[Content_Types].xml']!)).toContain('macroEnabled.main+xml')
  expect(strFromU8(zip['ppt/slides/slide1.xml']!)).toContain('<a:tbl>')
})

test('Save as type pptx from a pptm says the macros are not saved and drops them', async ({
  page,
}, testInfo) => {
  const path = await variant(
    testInfo.outputPath('Macros.pptm'),
    'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
    { 'ppt/vbaProject.bin': new Uint8Array([0xcc, 0x61]) },
  )
  await openFile(page, path)
  await editor(page, 'slides')
  const next = page.waitForEvent('download')
  await fileMenuItem(page, /^Save As…/)
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser).not.toContainText('Macros are not saved in this format.')
  await pickMenu(chooser, 'pptx')
  await expect(chooser).toContainText('Macros are not saved in this format.')
  await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toBe('Macros.pptx')
  const zip = unzipSync(new Uint8Array(await readFile(await download.path())))
  expect(zip['ppt/vbaProject.bin']).toBeUndefined()
  expect(strFromU8(zip['[Content_Types].xml']!)).toContain(PRESENTATION)
})

test('a ppsm opens as a new pptm with its macros', async ({ page }, testInfo) => {
  const vba = new Uint8Array([0xcc, 0x61, 0x00, 0x01, 0x02])
  const path = await variant(
    testInfo.outputPath('Show.ppsm'),
    'application/vnd.ms-powerpoint.slideshow.macroEnabled.main+xml',
    { 'ppt/vbaProject.bin': vba },
  )
  await openFile(page, path)
  await editor(page, 'slides')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Show.pptm')
  const saved = await saveDownload(page, testInfo, 'saved.pptm', 'pptm')
  expect(saved.download.suggestedFilename()).toBe('Show.pptm')
  const zip = unzipSync(new Uint8Array(saved.bytes))
  expect(Array.from(zip['ppt/vbaProject.bin']!)).toEqual(Array.from(vba))
})

test('a potx opens as a new presentation', async ({ page }, testInfo) => {
  const path = await variant(
    testInfo.outputPath('Brand.potx'),
    'application/vnd.openxmlformats-officedocument.presentationml.template.main+xml',
  )
  await openFile(page, path)
  const frame = await editor(page, 'slides')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Brand.pptx')
  await frame.locator('body').click({ position: { x: 5, y: 5 } })
  const next = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await next
  expect(download.suggestedFilename()).toBe('Brand.pptx')
  const zip = unzipSync(new Uint8Array(await readFile(await download.path())))
  expect(strFromU8(zip['[Content_Types].xml']!)).toContain(PRESENTATION)
})

test('a ppsx keeps its slideshow type when edited', async ({ page }, testInfo) => {
  const slideshow =
    'application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml'
  const path = await variant(testInfo.outputPath('Show.ppsx'), slideshow)
  await openFile(page, path)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-table]').click()
  const saved = await saveDownload(page, testInfo, 'saved.ppsx')
  expect(saved.download.suggestedFilename()).toBe('Show.ppsx')
  const zip = unzipSync(new Uint8Array(saved.bytes))
  expect(strFromU8(zip['[Content_Types].xml']!)).toContain(slideshow)
  expect(strFromU8(zip['ppt/slides/slide1.xml']!)).toContain('<a:tbl>')
})
