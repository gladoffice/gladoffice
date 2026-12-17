// SPDX-License-Identifier: Apache-2.0
// A light field in a deck (docs/spec/editors/design-objects.md, Light fields): it plays live
// in Present (a canvas over the element whose pixels change) and in the exported HTML deck
// (the runtime draws it on a canvas of its own, frame after frame). The document is a .glad
// dropped on the start page, as motion-policy.spec.ts does.
import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import type { ArtboardDocument, LightFieldElement } from '../../packages/artboard/src/types'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.setTimeout(120_000)

function deck(): ArtboardDocument {
  const doc = createDocument({ name: 'Light', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const slide = doc.pages[0]!
  slide.background = '#0b1437'
  const field: LightFieldElement = {
    id: 'light',
    type: 'lightfield',
    name: 'Light',
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    rotation: 0,
    opacity: 1,
    field: {
      seed: 3,
      still: 2000,
      layers: [
        { kind: 'strands', form: 'ribbon', count: 40, points: 120, colors: ['#16e0c6', '#7c5cff'] },
      ],
      keys: {
        'layers.0.amp': [
          { at: 0, value: 0 },
          { at: 2000, value: 215, ease: 'settle' },
        ],
      },
    },
  }
  slide.elements = [field, createText({ id: 'title', text: 'Light', x: 100, y: 100 } as never)]
  return doc
}

/** a short hash of a canvas's pixels and how many are lit */
const pixels = (canvas: Locator) =>
  canvas.evaluate((c: HTMLCanvasElement) => {
    const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    let h = 0
    let lit = 0
    for (let i = 0; i < data.length; i += 16) {
      h = (h * 31 + data[i]! + data[i + 1]! * 7 + data[i + 2]! * 13 + data[i + 3]! * 17) | 0
      if (data[i + 3]! > 8) lit++
    }
    return `${h}:${lit}`
  })

/** the canvas changes frame after frame and draws something */
async function plays(canvas: Locator) {
  await expect(canvas).toBeAttached({ timeout: 30_000 })
  const seen = new Set<string>()
  await expect
    .poll(async () => seen.add(await pixels(canvas)).size, { timeout: 15_000 })
    .toBeGreaterThan(2)
  expect(Number((await pixels(canvas)).split(':')[1])).toBeGreaterThan(0)
}

async function open(page: Page, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, `${doc.name}.glad`, gladBytes(doc), GLAD_MIME)
  return editor(page, 'slides')
}

test('a light field animates in Present and in the exported website', async ({
  page,
}, testInfo) => {
  const frame = await open(page, deck())
  // the editing canvas shows its picture, never a live canvas
  await expect(
    frame.locator('.artboard-viewport [data-el-id="light"] [data-lightfield]'),
  ).toBeVisible()
  await expect(frame.locator('.artboard-viewport canvas[data-lightfield-live]')).toHaveCount(0)

  // Present: a live canvas over the element, playing
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  await plays(
    frame.locator('.artboard-tr [data-el-id="light"] canvas[data-lightfield-live]').first(),
  )
  await frame.locator('body').press('Escape')

  // the exported HTML deck: the runtime draws it on its own canvas
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const file = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(file)
  expect(file).toMatch(/\.html$/)
  const html = readFileSync(file, 'utf8')
  expect(html).toContain('data-field=')
  expect(html).toContain('artboardLightFields(')
  // no request leaves the page: the runtime is inline. A page of its own, so the app's late
  // lazy chunks (Firefox still loads ToastHost after the download) are not counted
  const site = await page.context().newPage()
  const requests: string[] = []
  site.on('request', (r) => void (r.url().startsWith('file:') || requests.push(r.url())))
  await site.goto(pathToFileURL(file).href)
  await plays(site.locator('[data-lightfield][data-field] > canvas').first())
  expect(requests).toEqual([])
  await site.close()
})
