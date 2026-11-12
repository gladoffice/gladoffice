// SPDX-License-Identifier: Apache-2.0
// The DjVu & XPS viewer in the shell (docs/spec/viewers.md, Fixed-page documents).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const NS = 'http://schemas.microsoft.com/xps/2005/06'

/** an XPS package of `count` letter pages, each with its number as text and a box */
function xps(count: number): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '_rels/.rels': strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="R0" Type="${NS}/fixedrepresentation" Target="/FixedDocSeq.fdseq"/></Relationships>`,
    ),
    'FixedDocSeq.fdseq': strToU8(
      `<FixedDocumentSequence xmlns="${NS}"><DocumentReference Source="Documents/1/FixedDoc.fdoc"/></FixedDocumentSequence>`,
    ),
    'Documents/1/FixedDoc.fdoc': strToU8(
      `<FixedDocument xmlns="${NS}">${Array.from({ length: count }, (_, i) => `<PageContent Source="Pages/${i + 1}.fpage"/>`).join('')}</FixedDocument>`,
    ),
  }
  for (let i = 0; i < count; i++)
    files[`Documents/1/Pages/${i + 1}.fpage`] = strToU8(
      `<FixedPage xmlns="${NS}" Width="816" Height="1056"><Path Data="M 96,96 L 720,96 720,300 96,300 Z" Fill="#FF3366AA"/><Glyphs Fill="#FF000000" FontRenderingEmSize="24" OriginX="96" OriginY="400" UnicodeString="Page ${i + 1}"/></FixedPage>`,
    )
  return zipSync(files)
}

/** an IFF chunk: id, big-endian length, data, padded to an even length */
function chunk(id: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length + (data.length & 1))
  out.set(strToU8(id))
  new DataView(out.buffer).setUint32(4, data.length)
  out.set(data, 8)
  return out
}

/** a one-page DjVu file whose only layer is a JPEG background (BGjp) of the page's size */
function jpegDjvu(jpeg: Uint8Array, width: number, height: number): Buffer {
  // INFO: width, height (big-endian), version 24/0, 100 dpi (little-endian), gamma 2.2, no turn
  const info = new Uint8Array([
    width >> 8,
    width & 255,
    height >> 8,
    height & 255,
    24,
    0,
    100,
    0,
    22,
    1,
  ])
  const body = [strToU8('DJVU'), chunk('INFO', info), chunk('BGjp', jpeg)]
  const form = chunk('FORM', new Uint8Array(body.flatMap((part) => [...part])))
  return Buffer.concat([Buffer.from('AT&T'), Buffer.from(form)])
}

/** a bundled two-page DjVu file from the decoder's own fixtures */
const djvuFixture = () =>
  readFileSync(join(__dirname, '../../packages/djvu/tests/fixtures/bundle.djvu'))

test('a DjVu file opens and shows its first page', async ({ page }) => {
  await page.goto('./')
  await dropFile(page, 'scan.djvu', djvuFixture(), 'image/vnd.djvu')
  const root = await editor(page, 'paged')
  await expect(root.locator('.pv-page').first().locator('canvas')).toBeVisible()
  await expect(root.locator('[data-pv-page]')).toHaveValue('1')
  await expect(root.locator('[data-pv-count]')).toHaveText('/ 2')
})

test('a DjVu page with a JPEG background shows it and saves as PDF', async ({ page }, testInfo) => {
  await page.goto('./')
  // the picture: red on the left, blue on the right, a black square at the top left
  const jpeg = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(300, 200)
    const g = canvas.getContext('2d')!
    g.fillStyle = '#ff0000'
    g.fillRect(0, 0, 150, 200)
    g.fillStyle = '#0000ff'
    g.fillRect(150, 0, 150, 200)
    g.fillStyle = '#000000'
    g.fillRect(10, 10, 50, 50)
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 })
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
  await dropFile(page, 'photo.djvu', jpegDjvu(new Uint8Array(jpeg), 300, 200), 'image/vnd.djvu')
  const root = await editor(page, 'paged')
  const canvas = root.locator('.pv-page').first().locator('canvas')
  await expect(canvas).toBeVisible()
  // pixels at fractions of the page: the square, the red half, the blue half
  const colours = await canvas.evaluate((el: HTMLCanvasElement) =>
    [
      [35 / 300, 35 / 200],
      [100 / 300, 150 / 200],
      [250 / 300, 100 / 200],
    ].map(([fx, fy]) => [
      ...el
        .getContext('2d')!
        .getImageData(Math.floor(fx! * el.width), Math.floor(fy! * el.height), 1, 1).data,
    ]),
  )
  const near = (got: number[], want: number[]) =>
    want.every((value, i) => Math.abs(got[i]! - value) < 40)
  expect(near(colours[0]!, [0, 0, 0]), `square ${colours[0]}`).toBe(true)
  expect(near(colours[1]!, [255, 0, 0]), `red ${colours[1]}`).toBe(true)
  expect(near(colours[2]!, [0, 0, 255]), `blue ${colours[2]}`).toBe(true)
  const { bytes } = await saveDownload(page, testInfo, 'photo.pdf', 'pdf')
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
})

test('an XPS file opens, turns pages and saves as PDF', async ({ page }, testInfo) => {
  await page.goto('./')
  await dropFile(page, 'report.xps', Buffer.from(xps(3)), 'application/vnd.ms-xpsdocument')
  const root = await editor(page, 'paged')
  await expect(root.locator('.pv-page').first().locator('svg text')).toHaveText('Page 1')
  await expect(root.locator('[data-pv-count]')).toHaveText('/ 3')
  await root.locator('[data-pv-next]').click()
  await expect(root.locator('[data-pv-page]')).toHaveValue('2')
  await root.locator('[data-pv-page]').fill('3')
  await root.locator('[data-pv-page]').press('Enter')
  await expect(root.locator('[data-pv-page]')).toHaveValue('3')
  await expect(root.locator('.pv-page').nth(2).locator('svg text')).toHaveText('Page 3')
  const { bytes, download } = await saveDownload(page, testInfo, 'report.pdf', 'pdf')
  expect(download.suggestedFilename()).toBe('report.pdf')
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('report.xps')
})
