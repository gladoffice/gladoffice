// SPDX-License-Identifier: Apache-2.0
// A JPEG turned by its Exif orientation is drawn upright when it goes into a document
// (docs/spec/architecture.md, Office compatibility on save, pictures): dropped by the user or
// inserted by the agent, each of the eight orientations shows a wide four-colour picture in the
// editor, and the saved docx holds upright pixels, since not every reader of a Word file
// applies the orientation. The fixtures are our own (e2e/web/fixtures/exif/make.mjs).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { jpegOrientation } from '@gladoffice/ooxml-repair/jpeg'
import JSZip from 'jszip'
import { configureProvider, mockMessages, textReply } from './agent-helpers'
import { dropOn, editor, fallbackFileApis, repoRoot, saveDownload } from './helpers'

test.use({ serviceWorkers: 'block' })

const ORIENTATIONS = [1, 2, 3, 4, 5, 6, 7, 8]
const fixture = (orientation: number) =>
  resolve(repoRoot, `e2e/web/fixtures/exif/orientation-${orientation}.jpg`)
/** the upright picture's quadrants: top left, top right, bottom left, bottom right */
const QUADRANTS = [
  [220, 30, 30],
  [30, 170, 60],
  [30, 60, 220],
  [240, 210, 30],
]
type Seen = { width: number; height: number; quadrants: number[][] }

function expectUpright(seen: Seen, what: string) {
  expect(seen.width, `${what}: wider than tall`).toBeGreaterThan(seen.height)
  seen.quadrants.forEach((colour, i) =>
    colour.forEach((channel, c) =>
      expect(
        Math.abs(channel - QUADRANTS[i]![c]!),
        `${what}: quadrant ${i} is ${colour.join(',')}`,
      ).toBeLessThan(40),
    ),
  )
}

/** A picture as the browser shows it, sampled in the middle of each quadrant. */
function sample(page: Page, dataUrl: string): Promise<Seen> {
  return page.evaluate(async (src) => {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const at = (x: number, y: number) => [
      ...context
        .getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1)
        .data.slice(0, 3),
    ]
    return {
      width: canvas.width,
      height: canvas.height,
      quadrants: [at(0.25, 0.25), at(0.75, 0.25), at(0.25, 0.75), at(0.75, 0.75)],
    }
  }, dataUrl)
}

/** each fixture's upright width (make.mjs), which tells the pictures apart */
const WIDTHS = ORIENTATIONS.map((orientation) => 48 + 8 * orientation)
const sorted = (widths: number[]) => [...widths].sort((a, b) => a - b)

/** Every picture in the editor, as the page shows it: its sides and its colours. */
async function expectEditorUpright(page: Page, docs: FrameLocator) {
  const pictures = docs.locator('.editor-scroll .tiptap img[src^="data:image/"]')
  await expect(pictures).toHaveCount(ORIENTATIONS.length, { timeout: 60_000 })
  const widths: number[] = []
  for (const [i, picture] of (await pictures.all()).entries()) {
    const shown = (await picture.screenshot()).toString('base64')
    expectUpright(await sample(page, `data:image/png;base64,${shown}`), `picture ${i + 1} shown`)
    widths.push(await picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
  }
  // every fixture once: none of them came in twice in place of another
  expect(sorted(widths)).toEqual(WIDTHS)
}

/** The pictures of a saved docx in document order: their frames and stored bytes. */
async function docxPictures(bytes: Buffer) {
  const zip = await JSZip.loadAsync(bytes)
  const xml = await zip.file('word/document.xml')!.async('string')
  const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
  const targets = new Map<string, string>()
  for (const [tag] of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(tag)?.[1]
    const target = /\bTarget="([^"]+)"/.exec(tag)?.[1]
    if (id && target) targets.set(id, target)
  }
  const pictures = []
  for (const [drawing] of xml.matchAll(/<w:drawing>[\s\S]*?<\/w:drawing>/g)) {
    const extent = /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(drawing)!
    const xfrm = /<a:xfrm\b[^>]*>/.exec(drawing)?.[0] ?? ''
    const embed = /<a:blip\b[^>]*r:embed="([^"]+)"/.exec(drawing)![1]!
    const media = await zip.file(`word/${targets.get(embed)}`)!.async('nodebuffer')
    pictures.push({ cx: Number(extent[1]), cy: Number(extent[2]), xfrm, media })
  }
  return pictures
}

async function expectSavedUpright(page: Page, testInfo: TestInfo) {
  const { bytes } = await saveDownload(page, testInfo, 'exif.docx')
  const pictures = await docxPictures(bytes)
  expect(pictures).toHaveLength(ORIENTATIONS.length)
  const widths: number[] = []
  for (const [i, picture] of pictures.entries()) {
    const what = `picture ${i + 1} in the docx`
    // upright pixels: no orientation left to apply and no turn or flip on the frame
    expect(jpegOrientation(new Uint8Array(picture.media)), what).toBeLessThanOrEqual(1)
    expect(picture.xfrm, what).not.toMatch(/\b(rot|flipH|flipV)="/)
    expect(picture.cx, `${what}: frame wider than tall`).toBeGreaterThan(picture.cy)
    const type = picture.media[0] === 0xff ? 'jpeg' : 'png'
    const base64 = picture.media.toString('base64')
    const seen = await sample(page, `data:image/${type};base64,${base64}`)
    expectUpright(seen, what)
    widths.push(seen.width)
  }
  expect(sorted(widths)).toEqual(WIDTHS)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('a JPEG in each Exif orientation dropped on a page shows and saves upright', async ({
  page,
}, testInfo) => {
  await page.goto('/#/new/docs')
  const docs = await editor(page, 'docs')
  const body = docs.locator('.ProseMirror').first()
  await body.click()
  await page.keyboard.type('Pictures in every orientation')
  const line = body.locator('p', { hasText: 'Pictures in every orientation' })
  for (const orientation of ORIENTATIONS) {
    const name = `orientation-${orientation}.jpg`
    await dropOn(line, name, 'image/jpeg', readFileSync(fixture(orientation)))
    await expect(body.locator('img[src^="data:image/"]')).toHaveCount(orientation, {
      timeout: 30_000,
    })
  }
  await expectEditorUpright(page, docs)
  await expectSavedUpright(page, testInfo)
})

test('a JPEG in each Exif orientation the agent inserts shows and saves upright', async ({
  page,
}, testInfo) => {
  // one turn inserts every attachment, then the run ends
  const requests = await mockMessages(page, [
    {
      content: ORIENTATIONS.map((_, i) => ({
        type: 'tool_use',
        id: `toolu_picture_${i}`,
        name: 'insert_picture',
        input: { url: `attachment:${i}` },
      })),
      stop_reason: 'tool_use',
    },
    textReply('The pictures are in.'),
  ])
  await page.goto('/')
  await configureProvider(page)
  await page.locator('.create-card.docs').click()
  const docs = await editor(page, 'docs')
  await page.locator('#ai-button').click()
  const dock = page.locator('#agent-dock')
  const chooser = page.waitForEvent('filechooser')
  await dock.getByRole('button', { name: 'Attach files' }).click()
  await (await chooser).setFiles(ORIENTATIONS.map(fixture))
  await expect(dock.getByRole('list', { name: 'Attachments' })).toContainText('orientation-8.jpg')
  const composer = dock.getByRole('textbox', { name: 'Your message' })
  await composer.fill('Insert the attached pictures.')
  await composer.press('Enter')
  await expect(dock.getByRole('log', { name: 'Conversation' })).toContainText(
    'The pictures are in.',
    { timeout: 120_000 },
  )
  expect(requests[1], 'an insert was refused').not.toContain('"is_error":true')
  await expectEditorUpright(page, docs)
  await expectSavedUpright(page, testInfo)
})
