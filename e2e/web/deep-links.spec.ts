// SPDX-License-Identifier: Apache-2.0
// Deep links (docs/spec/shell.md, Deep links): ?lang=, /new?template= and
// /new?format=&style= from other sites.
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { parseGladOfficeFile } from '../../packages/artboard/src/export/gladoffice-file'
import type { CanvasElement } from '../../packages/artboard/src/types'
import { resolveStyle } from '../../packages/stylepick/src/engine/resolve'
import { editor, fallbackFileApis } from './helpers'

/** a template every build ships (the first of the catalogue's presentations) */
const TEMPLATE = 'presentation-brno-quiet-circle-report-g8302'

test('lang overrides a stored choice and leaves the address', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('gladoffice-lang', 'de'))
  await page.goto('/?lang=fr&keep=1#/home')
  await expect(page.locator('html')).toHaveAttribute('lang', /^fr\b/)
  expect(await page.evaluate(() => localStorage.getItem('gladoffice-lang'))).toBe('fr')
  // the route and other parameters stay; lang is gone, so a reload keeps the saved choice only
  await expect(page).toHaveURL(/\/\?keep=1#\/home$/)
  await page.goto('/?lang=xx')
  await expect(page.locator('html')).toHaveAttribute('lang', /^fr\b/)
})

test('/new?template= opens a document from the template', async ({ page }) => {
  await page.goto(`/new?template=${TEMPLATE}&lang=ja`)
  await editor(page, 'design')
  await expect(page.locator('.tab.design[aria-selected="true"]')).toHaveCount(1)
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page.locator('html')).toHaveAttribute('lang', /^ja\b/)
  // neither parameter is left: Back returns Home and never makes a second document
  await expect(page).not.toHaveURL(/template=|lang=/)
  await page.goBack()
  await expect(page).toHaveURL(/#\/home$/)
  await expect(page.locator('.tab')).toHaveCount(1)
})

test('an unknown template opens Home with a notice', async ({ page }) => {
  await page.goto('/new?template=no-such-template')
  await expect(page.getByText(/This template link leads nowhere/)).toBeVisible()
  await expect(page.locator('.tab')).toHaveCount(0)
  await expect(page).toHaveURL(/#\/home$/)
})

test('/new?format=poster&style= opens a blank poster in the style', async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  await fallbackFileApis(page)
  await page.goto('/new?format=poster&style=ukiyo-e&lang=en')
  const frame = await editor(page, 'design')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveAttribute(
    'title',
    /Untitled design/,
  )
  await expect(page).not.toHaveURL(/format=|style=/)
  // the document as Ctrl+S writes it: the poster's size, in the style from the start
  const next = page.waitForEvent('download')
  await frame.locator('.artboard-root').press('Control+s')
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const doc = parseGladOfficeFile(await readFile(path, 'utf8'))
  const style = resolveStyle('ukiyo-e')
  expect([doc.width, doc.height]).toEqual([1296, 1728])
  expect(doc.design?.items.colour).toBe(style.items.colour)
  expect(doc.design?.items.fonts).toBe(style.items.fonts)
  const flat = (els: CanvasElement[]): CanvasElement[] =>
    els.flatMap((el) => [el, ...(el.type === 'group' ? flat(el.children) : [])])
  const els = flat(doc.pages[0]!.elements)
  expect(els.some((el) => el.deco === 'texture')).toBe(true)
  expect(els.some((el) => el.deco === 'ornament' && !el.hidden)).toBe(true)
  const title = els.find((el) => el.type === 'text' && el.placeholder === 'title')
  expect(title).toMatchObject({ fontFamily: style.values.fonts.heading.family })
  expect(doc.pages[0]!.background).not.toBe('#ffffff')
})

test('/new?format=business-card&style= opens a blank business card in the style', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  await fallbackFileApis(page)
  await page.goto('/new?format=business-card&style=bauhaus&lang=en')
  const frame = await editor(page, 'design')
  await expect(page.locator('.tab')).toHaveCount(1)
  const next = page.waitForEvent('download')
  await frame.locator('.artboard-root').press('Control+s')
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const doc = parseGladOfficeFile(await readFile(path, 'utf8'))
  const style = resolveStyle('bauhaus')
  expect([doc.width, doc.height]).toEqual([525, 300])
  expect(doc.design?.items.colour).toBe(style.items.colour)
  expect(doc.design?.items.fonts).toBe(style.items.fonts)
})
