// SPDX-License-Identifier: Apache-2.0
// Linked tabs (docs/spec/shell.md, Linked tabs; docs/spec/picture-editor.md, Linked tab;
// docs/spec/audio.md, Linked tabs): a picture or a sound of a design edited in its own tab,
// saved back into the design.
import { expect, test, type Page } from '@playwright/test'
import { writeWav } from '../../packages/audio-core/src/wav'
import { createMedia } from '../../packages/artboard/src/media/media'
import { createDocument, createImage } from '../../packages/artboard/src/utils/factory'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** a design with one white picture, 200 × 150, dropped on Home */
async function designWithPicture(page: Page) {
  await page.goto('/')
  const src = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 200
    c.height = 150
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 200, 150)
    return c.toDataURL('image/png')
  })
  const doc = createDocument({ width: 800, height: 600 })
  doc.name = 'Holiday'
  const picture = createImage({ src, x: 100, y: 100, width: 400, height: 300, name: 'Harbour' })
  doc.pages[0]!.elements.push(picture)
  await dropFile(
    page,
    'Holiday.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'design')
  const element = frame.locator(`.artboard-page-shell [data-el-id="${picture.id}"]`)
  await expect(element).toBeVisible()
  return { frame, element, src }
}

test('Edit picture opens in a new tab, Save updates the picture in the design, and undo there restores it', async ({
  page,
}) => {
  const { element, frame, src } = await designWithPicture(page)
  const shown = () => element.locator('img').first().getAttribute('src')
  expect(await shown()).toBe(src)
  await element.click()
  await element.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Edit image in a new tab' }).click()

  // a Picture tab named after the design and the picture, with the chip back to the design
  const root = await editor(page, 'picture')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Holiday')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Harbour.png')
  const chip = page.locator('.editor-panel:not([hidden]) [data-linked-chip]')
  await expect(chip).toHaveText('Linked to Holiday')

  // a stroke, then Save: the design's picture changes, the tab is clean
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await root.locator('[data-pe-size]').fill('40')
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveAttribute('title', /Unsaved/)
  await page.keyboard.press('Control+s')
  await expect(page.locator('#notices')).toContainText('Image updated from its editing tab')
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Unsaved/)
  await expect.poll(shown).not.toBe(src)
  const edited = await shown()

  // the chip goes to the design, where Undo restores the picture and Redo brings it back
  await chip.click()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Holiday')
  await expect(page.locator('.tab[aria-selected="true"]')).not.toContainText('Harbour')
  await frame.locator('.artboard-page-shell').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect.poll(shown).toBe(src)
  await page.keyboard.press('Control+y')
  await expect.poll(shown).toBe(edited)
})

test('background music edited in a linked Music tab plays the new piece on the page', async ({
  page,
}) => {
  test.setTimeout(300_000)
  await page.goto('/')
  await page.getByRole('link', { name: 'New Website', exact: true }).click()
  const frame = await editor(page, 'design')
  // the shortest library piece, its first 2 seconds, as the page's background music
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-background-music]').first().click()
  const dialog = frame.locator('[data-music-dialog]')
  const pieces = dialog.locator('[data-music-piece]')
  await expect(pieces.first()).toBeVisible({ timeout: 30_000 })
  const lengths = (
    await pieces.locator('[data-music-choose] span:last-child').allTextContents()
  ).map((text) => {
    const [m, s] = text.trim().split(':').map(Number)
    return m! * 60 + s!
  })
  const shortest = lengths.indexOf(Math.min(...lengths))
  await pieces.nth(shortest).locator('[data-music-choose]').click()
  await dialog.locator('[data-music-end]').fill('2')
  await dialog.locator('[data-music-end]').press('Tab')
  await frame.locator('[data-music-apply]').click()
  await expect(dialog).toHaveCount(0, { timeout: 120_000 })
  const media = frame.locator('.artboard-viewport [data-el-type="media"]')
  await expect(media).toHaveCount(1)
  const audio = media.locator('audio')
  /** the clip as it plays: its source and length */
  const clip = async () => {
    await frame.getByRole('button', { name: 'Play', exact: true }).first().click()
    await expect(audio).toHaveCount(1)
    const src = await audio.getAttribute('src')
    const seconds = await audio.evaluate(
      (el: HTMLAudioElement) =>
        new Promise<number>((done) => {
          if (el.readyState >= 1) return done(el.duration)
          el.addEventListener('loadedmetadata', () => done(el.duration), { once: true })
        }),
    )
    const loop = await audio.evaluate((el: HTMLAudioElement) => el.loop)
    await frame.getByRole('button', { name: 'Stop', exact: true }).first().click()
    return { src, seconds, loop }
  }
  const before = await clip()
  expect(before.seconds).toBeLessThan(2.2)

  // its piece in a linked Music tab
  await media.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Edit in the Music editor' }).click()
  await editor(page, 'music')
  const chip = page.locator('.editor-panel:not([hidden]) [data-linked-chip]')
  await expect(chip).toHaveText(/^Linked to /)
  await page.keyboard.press('Control+s')
  await expect(page.locator('#notices')).toContainText('Music updated from its editing tab', {
    timeout: 180_000,
  })

  // back on the page: the clip is the whole piece now, still looping background music
  await chip.click()
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(media).toHaveCount(1)
  const after = await clip()
  expect(after.src).not.toBe(before.src)
  expect(after.seconds).toBeGreaterThan(Math.max(2.5, lengths[shortest]! - 2))
  expect(after.loop).toBe(true)
})

test('a voice clip edited in a linked Audio tab plays the shorter sound on the page', async ({
  page,
}) => {
  // a design with one voice clip: two seconds of a tone as a WAV
  await page.goto('/')
  const rate = 44100
  const tone = Float32Array.from(
    { length: rate * 2 },
    (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / rate),
  )
  const wav = Buffer.from(writeWav([tone], rate)).toString('base64')
  const doc = createDocument({ width: 800, height: 600 })
  doc.name = 'Talk'
  const clip = createMedia({
    kind: 'audio',
    src: `data:audio/wav;base64,${wav}`,
    mimeType: 'audio/wav',
    name: 'Greeting',
  })
  doc.pages[0]!.elements.push(clip)
  await dropFile(
    page,
    'Talk.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'design')
  const media = frame.locator(`.artboard-page-shell [data-el-id="${clip.id}"]`)
  await expect(media).toBeVisible()
  const audio = media.locator('audio')
  /** the clip's length as it plays */
  const seconds = async () => {
    await frame.getByRole('button', { name: 'Play', exact: true }).first().click()
    await expect(audio).toHaveCount(1)
    const length = await audio.evaluate(
      (el: HTMLAudioElement) =>
        new Promise<number>((done) => {
          if (el.readyState >= 1) return done(el.duration)
          el.addEventListener('loadedmetadata', () => done(el.duration), { once: true })
        }),
    )
    await frame.getByRole('button', { name: 'Stop', exact: true }).first().click()
    return length
  }
  expect(await seconds()).toBeCloseTo(2, 1)

  // its sound in a linked Audio tab, named after the design and the clip
  await media.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Edit in the Audio editor' }).click()
  const root = await editor(page, 'audio')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Talk')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Greeting')
  const chip = page.locator('.editor-panel:not([hidden]) [data-linked-chip]')
  await expect(chip).toHaveText('Linked to Talk')

  // the second half cut, then Save: the tab is clean and the design is told
  const wave = root.locator('canvas.au-wave').first()
  const box = (await wave.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  await root.getByRole('button', { name: 'Cut', exact: true }).click()
  await page.keyboard.press('Control+s')
  await expect(page.locator('#notices')).toContainText('Sound updated from its editing tab')
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Unsaved/)

  // back on the page: the same clip plays about one second
  await chip.click()
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(media).toBeVisible()
  const after = await seconds()
  expect(after).toBeGreaterThan(0.7)
  expect(after).toBeLessThan(1.3)
})
