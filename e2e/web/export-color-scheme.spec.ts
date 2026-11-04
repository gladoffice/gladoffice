// SPDX-License-Identifier: Apache-2.0
// An exported website carries both colour schemes (docs/spec/editors.md, Light and dark
// colours): it follows the visitor's system, and its toggle switches and remembers.
import { expect, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { textureFill } from '../../packages/artboard/src/textures/procedural'
import { useScheme } from '../../packages/artboard/src/utils/scheme'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import { dropFile, fallbackFileApis } from './helpers'

const SCHEME: NonNullable<ArtboardDocument['colorScheme']> = {
  light: {
    ground: '#ffffff',
    surface: '#f2f2f2',
    text: '#111111',
    muted: '#555555',
    primary: '#2255cc',
    accent: '#cc2255',
    accent2: '#cc5522',
    line: '#dddddd',
  },
  dark: {
    ground: '#101418',
    surface: '#1c2128',
    text: '#eeeeee',
    muted: '#aaaaaa',
    primary: '#88aaff',
    accent: '#ff88aa',
    accent2: '#ff9966',
    line: '#333a44',
  },
}

/** the document exported as HTML from the editor, unpacked; the folder it is in */
async function exportSite(
  page: import('@playwright/test').Page,
  doc: ArtboardDocument,
  outputPath: (name: string) => string,
): Promise<string> {
  await dropFile(
    page,
    'Night.glad',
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
  const zipPath = outputPath(download.suggestedFilename())
  await download.saveAs(zipPath)

  const { unzipSync } = await import('fflate')
  const files = unzipSync(new Uint8Array(readFileSync(zipPath)))
  const dir = outputPath('site')
  for (const [name, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), bytes)
  }
  return dir
}

test('an exported website follows the system scheme and its toggle switches and remembers it', async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000)
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = createDocument({ name: 'Night Market', width: 1200, height: 800 })
  doc.kind = 'site'
  doc.pages[0]!.background = '#ffffff'
  doc.pages[0]!.elements = [
    createText({
      id: 'title',
      text: 'Night Market',
      color: '#111111',
      x: 80,
      y: 80,
      width: 800,
      height: 80,
      fontSize: 64,
    }),
  ]
  doc.colorScheme = SCHEME
  const dir = await exportSite(page, doc, testInfo.outputPath.bind(testInfo))

  const site = await context.newPage()
  const url = pathToFileURL(join(dir, 'index.html')).href
  const colours = () =>
    site.evaluate(() => ({
      body: getComputedStyle(document.body).backgroundColor,
      title: getComputedStyle(
        document.querySelector('[data-el-id="title"] [style*="color"]') ??
          document.querySelector('[data-el-id="title"]')!,
      ).color,
      theme: document.documentElement.getAttribute('data-theme'),
    }))

  // a dark system: the dark set
  await site.emulateMedia({ colorScheme: 'dark' })
  await site.goto(url)
  expect(await colours()).toEqual({
    body: 'rgb(16, 20, 24)',
    title: 'rgb(238, 238, 238)',
    theme: null,
  })
  // a light system: the light set
  await site.emulateMedia({ colorScheme: 'light' })
  expect(await colours()).toMatchObject({ body: 'rgb(255, 255, 255)', title: 'rgb(17, 17, 17)' })

  // the toggle switches to dark and the choice stays after a reload
  const toggle = site.getByRole('button', { name: 'Switch between light and dark' })
  await expect(toggle).toBeVisible()
  await toggle.click()
  expect(await colours()).toEqual({
    body: 'rgb(16, 20, 24)',
    title: 'rgb(238, 238, 238)',
    theme: 'dark',
  })
  await site.reload()
  expect(await colours()).toEqual({
    body: 'rgb(16, 20, 24)',
    title: 'rgb(238, 238, 238)',
    theme: 'dark',
  })
  // a light choice wins over a dark system
  await site.emulateMedia({ colorScheme: 'dark' })
  await toggle.click()
  expect(await colours()).toEqual({
    body: 'rgb(255, 255, 255)',
    title: 'rgb(17, 17, 17)',
    theme: 'light',
  })
})

test("an exported website's page texture switches with the scheme", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000)
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = createDocument({ name: 'Paper Room', width: 1200, height: 800 })
  doc.kind = 'site'
  doc.pages[0]!.background = '#ffffff'
  doc.pages[0]!.backgroundImage = textureFill({
    kind: 'paper',
    seed: 3,
    scale: 1,
    contrast: 0.5,
    colors: ['#ffffff', '#c8c8c8'],
    blend: 'multiply',
    opacity: 0.4,
    base: '#ffffff',
  })
  doc.pages[0]!.elements = [
    createText({
      id: 'title',
      text: 'Paper Room',
      color: '#111111',
      x: 80,
      y: 80,
      width: 800,
      height: 80,
      fontSize: 64,
    }),
  ]
  doc.colorScheme = SCHEME
  const light = doc.pages[0]!.backgroundImage!.src
  const dark = useScheme(doc, 'dark').pages[0]!.backgroundImage!.src
  expect(dark).not.toBe(light)
  const dir = await exportSite(page, doc, testInfo.outputPath.bind(testInfo))

  const site = await context.newPage()
  /** the page tile that shows */
  const tile = () =>
    site.evaluate(() => {
      const shown = Array.from(document.querySelectorAll<HTMLElement>('[data-bg-image]')).filter(
        (n) => getComputedStyle(n).display !== 'none',
      )
      return shown.map((n) => n.style.backgroundImage)
    })
  await site.emulateMedia({ colorScheme: 'dark' })
  await site.goto(pathToFileURL(join(dir, 'index.html')).href)
  let shown = await tile()
  expect(shown).toHaveLength(1)
  expect(shown[0]).toContain(dark)
  await site.emulateMedia({ colorScheme: 'light' })
  shown = await tile()
  expect(shown).toHaveLength(1)
  expect(shown[0]).toContain(light)
  // the visitor's choice wins over the system
  await site.getByRole('button', { name: 'Switch between light and dark' }).click()
  shown = await tile()
  expect(shown).toHaveLength(1)
  expect(shown[0]).toContain(dark)
})
