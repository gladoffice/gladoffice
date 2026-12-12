// SPDX-License-Identifier: Apache-2.0
// The render tool in every editor (docs/spec/agent-editors.md, Render): the dock asks
// for a picture through a mocked Anthropic endpoint, and the next request carries it
// as a tool_result image that a browser decodes to real, non-blank pixels.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page, type Route } from '@playwright/test'
import { chooseProvider, closeAiDock, openAiSettings } from './bar-menu-helpers'
import { dismissReadyOffer, passConnectionTest } from './agent-helpers'
import {
  dropFile,
  editor,
  fallbackFileApis,
  repoRoot,
  type EditorRoot,
  type Kind,
  homeCardName,
} from './helpers'

test.use({ serviceWorkers: 'block' })

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST',
}
type Reply = { content: unknown[]; stop_reason: string }

/** Replies: `before` (made from the request body), then the render call, then text. */
async function mockRender(
  page: Page,
  input: Record<string, unknown>,
  before?: (body: string) => Reply,
) {
  const replies: (Reply | ((body: string) => Reply))[] = [
    ...(before ? [before] : []),
    {
      content: [{ type: 'tool_use', id: 'toolu_render', name: 'render', input }],
      stop_reason: 'tool_use',
    },
    { content: [{ type: 'text', text: 'I can see it.' }], stop_reason: 'end_turn' },
  ]
  const requests: string[] = []
  await page.route('https://api.anthropic.com/v1/messages', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = route.request().postData() ?? ''
    requests.push(body)
    const next = replies.shift() ?? {
      content: [{ type: 'text', text: 'I can see it.' }],
      stop_reason: 'end_turn',
    }
    const reply = typeof next === 'function' ? next(body) : next
    await route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'msg', type: 'message', role: 'assistant', ...reply }),
    })
  })
  return requests
}

async function configureProvider(page: Page): Promise<void> {
  await passConnectionTest(page)
  await openAiSettings(page)
  const panel = page.locator('#ai-panel')
  await chooseProvider(panel, 'anthropic')
  await panel.locator('#model').fill('test-model')
  await panel.locator('#key').fill('fake-gladoffice-test-key')
  await panel.getByRole('button', { name: 'Use these settings' }).click()
  await dismissReadyOffer(page)
  await closeAiDock(page)
}

const dock = (page: Page) => page.locator('#agent-dock')

/**
 * Sends (with `attach`, repository paths, as the message's attachments), waits for the answer
 * and returns the render result's text and images.
 */
async function render(page: Page, requests: string[], attach: string[] = []) {
  await page.locator('#ai-button').click()
  if (attach.length) {
    const chooser = page.waitForEvent('filechooser')
    await dock(page).getByRole('button', { name: 'Attach files' }).click()
    await (await chooser).setFiles(attach.map((path) => resolve(repoRoot, path)))
    await expect(dock(page).getByRole('list', { name: 'Attachments' })).toContainText(
      attach.at(-1)!.split('/').at(-1)!,
    )
  }
  const composer = dock(page).getByRole('textbox', { name: 'Your message' })
  await composer.fill('Look at it.')
  await composer.press('Enter')
  await expect(dock(page).getByRole('log', { name: 'Conversation' })).toContainText(
    'I can see it.',
    { timeout: 60_000 },
  )
  expect(requests[0]).toContain('"name":"render"')
  // the request right after the render call; a run that changed the document sends one
  // more, its Review before finishing round (docs/spec/ai.md, Style and self-review)
  type Block = { type: string; tool_use_id?: string; is_error?: boolean; content: unknown }
  const resultOf = (body: string) => {
    const messages = (JSON.parse(body) as { messages: { content: unknown }[] }).messages
    const blocks = messages.at(-1)!.content
    return Array.isArray(blocks)
      ? (blocks as Block[]).find((block) => block.tool_use_id === 'toolu_render')
      : undefined
  }
  const result = requests.map(resultOf).find(Boolean)!
  expect(result, 'no request carried the render result').toBeDefined()
  expect(result.is_error, JSON.stringify(result.content).slice(0, 300)).toBe(false)
  expect(Array.isArray(result.content), JSON.stringify(result.content).slice(0, 300)).toBe(true)
  const content = result.content as {
    type: string
    text?: string
    source?: { media_type: string; data: string }
  }[]
  return {
    text: content.find((block) => block.type === 'text')?.text ?? '',
    images: content.filter((block) => block.type === 'image').map((block) => block.source!),
  }
}

/** Size and the share of pixels that are not white, decoded by the browser. */
async function measure(page: Page, image: { media_type: string; data: string }) {
  return page.evaluate(async ({ media_type, data }) => {
    const picture = new Image()
    picture.src = `data:${media_type};base64,${data}`
    await picture.decode()
    const canvas = document.createElement('canvas')
    canvas.width = picture.naturalWidth
    canvas.height = picture.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(picture, 0, 0)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    let ink = 0
    let level = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i]! < 200 || pixels[i + 1]! < 200 || pixels[i + 2]! < 200) ink++
      level += pixels[i]! + pixels[i + 1]! + pixels[i + 2]!
    }
    const count = pixels.length / 4
    return { width: canvas.width, height: canvas.height, ink: ink / count, level: level / count }
  }, image)
}

/** How many pixels of the picture are within 40 of each colour, per channel. */
async function pixelsNear(
  page: Page,
  image: { media_type: string; data: string },
  colours: number[][],
): Promise<number[]> {
  return page.evaluate(
    async ({ image: { media_type, data }, colours }) => {
      const picture = new Image()
      picture.src = `data:${media_type};base64,${data}`
      await picture.decode()
      const canvas = document.createElement('canvas')
      canvas.width = picture.naturalWidth
      canvas.height = picture.naturalHeight
      const context = canvas.getContext('2d')!
      context.drawImage(picture, 0, 0)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      const counts = colours.map(() => 0)
      for (let i = 0; i < pixels.length; i += 4)
        colours.forEach((colour, c) => {
          if (colour.every((channel, k) => Math.abs(pixels[i + k]! - channel) < 40)) counts[c]!++
        })
      return counts
    },
    { image, colours },
  )
}

async function expectPicture(page: Page, image: { media_type: string; data: string }) {
  expect(image.media_type).toMatch(/^image\/(png|jpeg)$/)
  const { width, height, ink } = await measure(page, image)
  expect(Math.max(width, height)).toBeGreaterThan(200)
  expect(Math.max(width, height)).toBeLessThanOrEqual(1568)
  expect(ink).toBeGreaterThan(0.0005)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await configureProvider(page)
})

async function newDocument(page: Page, button: string, kind: Kind) {
  await page.getByRole('link', { name: homeCardName(button) }).click()
  return editor(page, kind)
}

test('render shows the AI a slide', async ({ page }) => {
  // the title placeholder gets text first: an empty slide draws as white paper
  const requests = await mockRender(page, { pages: [0] }, (body) => {
    const id = /id\\*":\\*"([\w-]+)\\*",\\*"type\\*":\\*"text/.exec(body)?.[1] ?? 'missing'
    return {
      content: [
        {
          type: 'tool_use',
          id: 'toolu_title',
          name: 'design_apply',
          input: { ops: [{ op: 'setText', id, text: 'Quarterly review' }] },
        },
      ],
      stop_reason: 'tool_use',
    }
  })
  const slides = await newDocument(page, 'New Slides', 'slides')
  await expect(slides.locator('.artboard-viewport [data-artboard-page]').first()).toBeVisible()
  const { text, images } = await render(page, requests)
  expect(text).toContain('page 0')
  expect(images).toHaveLength(1)
  await expectPicture(page, images[0]!)
})

test('render shows the AI a PDF page drawn by PDFium', async ({ page }) => {
  const requests = await mockRender(page, { pages: [1] })
  await dropFile(
    page,
    'sample.pdf',
    readFileSync(resolve(repoRoot, 'e2e/web/fixtures/pdf/sample.pdf')),
    'application/pdf',
  )
  await editor(page, 'pdf')
  const { text, images } = await render(page, requests)
  expect(text).toContain('page 1:')
  await expectPicture(page, images[0]!)
})

/**
 * Cells of the active sheet get values through the debug API (the grid and its print layout
 * show them); returns the sheet's id.
 */
async function fillCells(sheets: EditorRoot, range: string, values: string[][]): Promise<string> {
  return sheets.locator('body').evaluate(
    (_, { range, values }) => {
      type Api = {
        getActiveWorkbook(): {
          getActiveSheet(): {
            getSheetId(): string
            getRange(range: string): { setValues(values: string[][]): void }
          }
        }
      }
      const api = (window as Window & { __gladofficeDebug?: { univerAPI?: Api } }).__gladofficeDebug
        ?.univerAPI
      if (!api) throw new Error('Workbook is not ready')
      const sheet = api.getActiveWorkbook().getActiveSheet()
      sheet.getRange(range).setValues(values)
      return sheet.getSheetId()
    },
    { range, values },
  )
}
const typeIntoA1 = (sheets: EditorRoot) => fillCells(sheets, 'A1', [['Quarterly total 12345']])

test('render shows the AI the visible grid', async ({ page }) => {
  const requests = await mockRender(page, {})
  const sheets = await newDocument(page, 'New Sheet', 'sheets')
  await expect(sheets.locator('canvas').first()).toBeVisible()
  await typeIntoA1(sheets)
  const grid = await render(page, requests)
  // WebKit taints the grid canvas: the visible cells come as printed instead
  expect(grid.text).toMatch(/visible grid|visible cells A1:/)
  await expectPicture(page, grid.images[0]!)
})

// the print layout draws what the unit tests mock (docs/spec/sheets-agent.md, Render): a
// cell's fill and a picture in the range, our own JPEG in four colours
test('render shows the AI a range laid out as printed', async ({ page }) => {
  const FILL = [255, 0, 255]
  const QUADRANTS = [
    [220, 30, 30],
    [30, 170, 60],
    [30, 60, 220],
    [240, 210, 30],
  ]
  let sheetId = ''
  const requests = await mockRender(page, { range: 'A1:D8' }, () => ({
    content: [
      {
        type: 'tool_use',
        id: 'toolu_ops',
        name: 'propose_operations',
        input: {
          summary: 'A filled block and a picture',
          operations: [
            { op: 'formatRange', sheetId, range: 'B2:C3', format: { fillColor: '#FF00FF' } },
            { op: 'addImage', sheetId, path: 'attachment:0', anchorCell: 'B5' },
          ],
        },
      },
    ],
    stop_reason: 'tool_use',
  }))
  const sheets = await newDocument(page, 'New Sheet', 'sheets')
  await expect(sheets.locator('canvas').first()).toBeVisible()
  sheetId = await typeIntoA1(sheets)
  const printed = await render(page, requests, ['e2e/web/fixtures/exif/orientation-1.jpg'])
  expect(printed.text).toBe('Rendered 1 printed page(s) of A1:D8 on sheet "Sheet1".')
  await expectPicture(page, printed.images[0]!)
  const [fill, ...picture] = await pixelsNear(page, printed.images[0]!, [FILL, ...QUADRANTS])
  expect(fill, 'the fill of B2:C3').toBeGreaterThan(500)
  picture.forEach((count, i) => expect(count, `the picture's quadrant ${i}`).toBeGreaterThan(50))
})

// four pages at most, each drawn with the fonts of its own text (sheets-agent.md, Render);
// the rows darken in bands of 20, so each page is darker than the one before
test('render shows the AI the first four pages of a longer range', async ({ page }) => {
  const requests = await mockRender(page, { range: 'A1:A400' })
  const sheets = await newDocument(page, 'New Sheet', 'sheets')
  await expect(sheets.locator('canvas').first()).toBeVisible()
  const rows = Array.from({ length: 400 }, (_, i) => [`Printed row ${i + 1}`])
  await fillCells(sheets, 'A1:A400', rows)
  await sheets.locator('body').evaluate(() => {
    type Api = {
      getActiveWorkbook(): {
        getActiveSheet(): { getRange(range: string): { setBackgroundColor(color: string): void } }
      }
    }
    const sheet = (window as Window & { __gladofficeDebug?: { univerAPI?: Api } })
      .__gladofficeDebug!.univerAPI!.getActiveWorkbook()
      .getActiveSheet()
    for (let band = 0; band < 20; band++) {
      const grey = (250 - band * 12).toString(16).padStart(2, '0')
      sheet
        .getRange(`A${band * 20 + 1}:A${band * 20 + 20}`)
        .setBackgroundColor(`#${grey.repeat(3)}`)
    }
  })
  const printed = await render(page, requests)
  expect(printed.text).toMatch(
    /^Rendered the first 4 of ([5-9]|\d\d+) printed pages of A1:A400 on sheet "Sheet1"\.$/,
  )
  expect(printed.images).toHaveLength(4)
  const levels: number[] = []
  for (const image of printed.images) {
    await expectPicture(page, image)
    levels.push((await measure(page, image)).level)
  }
  // the pages in order, none of them twice
  for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeLessThan(levels[i - 1]!)
})

test('render shows the AI Docs pages from the page preview', async ({ page }) => {
  const requests = await mockRender(page, { pages: [1] })
  const docs = await newDocument(page, 'New Doc', 'docs')
  await docs.locator('.ProseMirror').first().click()
  await page.keyboard.type('A rendered paragraph for the AI.')
  const { text, images } = await render(page, requests)
  expect(text).toBe('Rendered page 1 of 1.')
  await expectPicture(page, images[0]!)
  // the preview opened for the render and closed again
  await expect(docs.locator('.pagination-preview')).toHaveCount(0)
})

// the ink check on the real page picture (docs/spec/docs-shared-agent.md, Render): the test
// above is the inked page, its output has no blank note
test("Docs render says an empty document's page is blank", async ({ page }) => {
  const requests = await mockRender(page, { pages: [1] })
  const docs = await newDocument(page, 'New Doc', 'docs')
  await expect(docs.locator('.ProseMirror').first()).toBeVisible()
  const { text } = await render(page, requests)
  expect(text).toBe('Rendered page 1 of 1. The document is empty, so the page is blank.')
})

test('render shows the AI a Markdown preview', async ({ page }) => {
  const requests = await mockRender(page, {})
  await dropFile(
    page,
    'notes.md',
    Buffer.from('# A heading the AI can see\n\nSome **bold** text.\n'),
    'text/markdown',
  )
  await editor(page, 'code')
  const { text, images } = await render(page, requests)
  // the preview's top, drawn on the content origin (2026-11-24)
  expect(text).toContain('Rendered the top of the preview')
  await expectPicture(page, images[0]!)
})
