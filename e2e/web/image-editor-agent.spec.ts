// SPDX-License-Identifier: Apache-2.0
// The image editor's AI (docs/spec/image-editor.md, AI → In the app): the shared dock talks
// to an Image tab with image_read and image_apply, against a mocked provider (no request
// leaves the machine); each image_apply is one undo step named "AI: <first op>".
import { expect, test, type Locator } from '@playwright/test'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'
import { editor, fallbackFileApis, nextFrame } from './helpers'

// provider requests must reach the route mock instead of the service worker
test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the colour in the middle of the editor's canvas */
async function centre(canvas: Locator): Promise<number[]> {
  return canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement
    const d = c
      .getContext('2d')!
      .getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data
    return [d[0]!, d[1]!, d[2]!]
  })
}

test('the assistant applies levels and a crop to a picture as undoable steps', async ({ page }) => {
  const requests = await mockMessages(page, [
    toolReply('image_read', {}),
    toolReply('image_apply', { ops: [{ op: 'levels', channels: [{ high: 128 }] }] }),
    toolReply('image_apply', { ops: [{ op: 'crop', x: 300, y: 200, width: 600, height: 400 }] }),
    textReply('Darkened the picture and cropped it to 600 × 400.'),
  ])
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
  // the dock is not there until a provider is configured or the AI button opens it
  await expect(page.locator('#agent-dock')).toHaveCount(0)
  await configureProvider(page)
  await page.locator('#ai-button').click()
  const dock = page.locator('#agent-dock')
  await expect(dock).toBeVisible()
  await expect(dock).not.toContainText('not available in this editor')
  const composer = dock.getByRole('textbox', { name: 'Your message' })
  await composer.fill('Make it darker and crop the middle.')
  await composer.press('Enter')
  await expect(dock.getByRole('log', { name: 'Conversation' })).toContainText(
    'Darkened the picture',
  )
  const tools = JSON.parse(requests[0]!).tools.map((tool: { name: string }) => tool.name)
  expect(tools).toEqual(
    expect.arrayContaining(['image_read', 'image_apply', 'picture_search', 'guide']),
  )
  // the picture's text reached the model
  expect(requests[1]).toContain('picture 1200 × 800 px')

  // two steps in the History panel, named after the AI
  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText(['Open', 'AI: Levels', 'AI: Crop'])
  await expect.poll(() => centre(canvas)).toEqual([128, 128, 128])

  // the editor's own undo takes each step back
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  await undo.click()
  await expect(history.getByRole('button', { name: 'AI: Levels' })).toHaveAttribute(
    'aria-current',
    'step',
  )
  await undo.click()
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
  await expect(undo).toBeDisabled()
})

// Retouch ops (Beta; docs/spec/image-editor.md, AI → Retouch ops)
test('the assistant clones and dodges a picture as undoable steps', async ({ page }) => {
  await mockMessages(page, [
    toolReply('image_apply', {
      ops: [
        { op: 'shape', shape: 'rectangle', x: 0, y: 0, width: 100, height: 100, color: '#204080' },
      ],
    }),
    toolReply('image_apply', {
      ops: [{ op: 'cloneStamp', source: [50, 50], points: [[600, 400]], size: 40, hardness: 100 }],
    }),
    toolReply('image_apply', {
      ops: [
        { op: 'tone', mode: 'dodge', points: [[600, 400]], size: 40, hardness: 100, exposure: 100 },
      ],
    }),
    textReply('Stamped the square into the middle and lightened it.'),
  ])
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
  await configureProvider(page)
  await page.locator('#ai-button').click()
  const dock = page.locator('#agent-dock')
  const composer = dock.getByRole('textbox', { name: 'Your message' })
  await composer.fill('Stamp the square into the middle, then lighten it.')
  await composer.press('Enter')
  await expect(dock.getByRole('log', { name: 'Conversation' })).toContainText('Stamped the square')

  const history = root.locator('[data-pe-panel="history"]')
  await expect(history.getByRole('button')).toHaveText([
    'Open',
    'AI: Shapes',
    'AI: Clone stamp',
    'AI: Dodge',
  ])
  // dodged: lighter than the stamped colour, still blue
  await nextFrame(canvas)
  const lit = await centre(canvas)
  expect(lit[2]!).toBeGreaterThan(lit[0]!)
  expect(lit[0]!).toBeGreaterThan(0x20)
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  await undo.click()
  await expect.poll(() => centre(canvas)).toEqual([0x20, 0x40, 0x80])
  await undo.click()
  await expect.poll(() => centre(canvas)).toEqual([255, 255, 255])
})
