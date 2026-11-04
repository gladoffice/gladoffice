// SPDX-License-Identifier: Apache-2.0
// A right-to-left template stores its rows in reading order (docs/spec/template-semantics.md,
// Reading order of right-to-left templates): its HTML export, laid out right to left, has the
// brand at the right and the navigation running leftwards from the home page, in DOM order.
import { expect, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createDocument } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument, Template } from '../../packages/artboard/src/types'
import { dropFile, fallbackFileApis } from './helpers'

const ID = 'website-cairo-horizon-journey-notes-g4527'

test("an Arabic template's export has the brand at the right and its DOM order is its reading order", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000)
  await fallbackFileApis(page)
  await page.goto('/')
  const t = JSON.parse(
    readFileSync(join(__dirname, `../../packages/templates/templates/${ID}.json`), 'utf8'),
  ) as Template
  // the template's own ids, so the export can be read by them (pictures left out)
  const doc: ArtboardDocument = {
    ...createDocument({ name: 'Cairo', width: t.width, height: t.height }),
    kind: 'site',
    pages: JSON.parse(JSON.stringify(t.pages).replace(/"asset:[^"]*"/g, '""')),
  }
  await dropFile(
    page,
    'Cairo.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  const frame = page.frameLocator('iframe[data-editor-kind="design"]').last()
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
  await dialog.getByRole('button', { name: 'Website folder (.zip)' }).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const zipPath = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(zipPath)
  const { unzipSync } = await import('fflate')
  const dir = testInfo.outputPath('site')
  for (const [name, bytes] of Object.entries(unzipSync(new Uint8Array(readFileSync(zipPath))))) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), bytes)
  }

  const site = await context.newPage()
  await site.setViewportSize({ width: 1440, height: 900 })
  await site.goto(pathToFileURL(join(dir, 'index.html')).href)
  expect(await site.evaluate(() => document.documentElement.dir)).toBe('rtl')
  const read = () =>
    site.evaluate(() => {
      const box = (id: string) => {
        const r = document.querySelector(`[data-el-id="${id}"]`)!.getBoundingClientRect()
        return { left: r.left, right: r.right, top: r.top }
      }
      const nav = ['nav1', 'nav2', 'nav3']
      const all = Array.from(document.querySelectorAll('[data-el-id]')).map((n) =>
        n.getAttribute('data-el-id'),
      )
      return {
        brand: box('brand'),
        nav: nav.map(box),
        // the nav links' order in the DOM
        dom: all.filter((id) => nav.includes(id!)),
        heading: box('a'),
        body: box('ab'),
        width: document.documentElement.clientWidth,
      }
    })
  const d = await read()
  // the brand starts the header at the right; the links run leftwards from the home page
  expect(d.brand.right).toBeGreaterThan(d.width - 200)
  expect(d.nav.every((n) => n.right < d.brand.left)).toBe(true)
  expect(d.dom).toEqual(['nav1', 'nav2', 'nav3'])
  expect(d.nav[0]!.left).toBeGreaterThan(d.nav[1]!.left)
  expect(d.nav[1]!.left).toBeGreaterThan(d.nav[2]!.left)
  // a heading stands right of its body, and above it on a phone
  expect(d.heading.left).toBeGreaterThan(d.body.right - 1)
  await site.setViewportSize({ width: 390, height: 844 })
  const p = await read()
  expect(p.heading.top).toBeLessThan(p.body.top)
})
