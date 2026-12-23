// SPDX-License-Identifier: Apache-2.0
// The image editor's animation (docs/spec/image-editor.md, Full image editor → Animation):
// Make animation, the frame strip under the canvas, playback, onion skin, and the delays and
// loop as they are saved in a GIF; an APNG and an animated WebP open as frames.
import { deflateSync, crc32 } from 'node:zlib'
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { webpLossless } from '@gladoffice/image-editor/formats/webp-lossless'
import { pickColor } from './color-field'
import { editor, fallbackFileApis, openFile, saveDownload } from './helpers'
import { browserWritesWebp } from './helpers/webp'

test.setTimeout(180_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const RED = [255, 0, 0]
const GREEN = [0, 255, 0]
const BLUE = [0, 0, 255]

/** the colour on the editor's canvas at a share of its width and height */
async function colourAt(canvas: Locator, fx = 0.5, fy = 0.5): Promise<number[]> {
  return canvas.evaluate(
    (node, [x, y]) => {
      const c = node as HTMLCanvasElement
      const d = c
        .getContext('2d')!
        .getImageData(Math.floor(c.width * x!), Math.floor(c.height * y!), 1, 1).data
      return [d[0]!, d[1]!, d[2]!]
    },
    [fx, fy],
  )
}

/** sets the foreground colour; the editor's keys work again once the colour input lets go of the focus */
async function foreground(root: Locator, hex: string) {
  await pickColor(root.locator('[data-pe-foreground]'), hex)
}

const frames = (root: Locator) => root.locator('.pe-frame-thumb')
const strip = (root: Locator) => root.locator('[data-pe-frames]')
const command = (root: Locator, id: string) => root.locator(`[data-command="image.frames.${id}"]`)
const delays = (root: Locator) => root.locator('[data-command="image.frames.delay"]')

/** a new picture of three layers (red, green, blue), made an animation with the Animation button */
async function threeFrames(page: Page) {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await foreground(root, '#ff0000')
  await page.keyboard.press('Alt+Backspace')
  for (const hex of ['#00ff00', '#0000ff']) {
    await root.locator('[data-pe-new-layer]').click()
    await foreground(root, hex)
    await page.keyboard.press('Alt+Backspace')
  }
  await expect.poll(() => colourAt(canvas)).toEqual(BLUE)
  await root.locator('[data-command="image.layers.animation"]').click()
  await expect(frames(root)).toHaveCount(3)
  return { root, canvas }
}

/** the delays (in 10 ms) of a GIF's frames, from its graphic control extensions */
function gifDelays(bytes: Buffer): number[] {
  const out: number[] = []
  for (let i = 0; i + 6 < bytes.length; i++)
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 0x04)
      out.push(bytes.readUInt16LE(i + 4))
  return out
}

/** the colours the canvas's middle shows in turn over `ms` */
async function sequence(canvas: Locator, ms: number): Promise<string[]> {
  return canvas.evaluate(async (node, span) => {
    const c = node as HTMLCanvasElement
    const out: string[] = []
    const end = performance.now() + span
    while (performance.now() < end) {
      const d = c.getContext('2d')!.getImageData(c.width >> 1, c.height >> 1, 1, 1).data
      const key = `${d[0]},${d[1]},${d[2]}`
      if (out[out.length - 1] !== key) out.push(key)
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
    return out
  }, ms)
}

test('Make animation shows the frame strip', async ({ page }) => {
  const { root, canvas } = await threeFrames(page)
  await expect(strip(root)).toBeVisible()
  await expect(root.locator('[data-command="image.layers.animation"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  // the Frames group, folded, in the Layers panel
  await expect(root.locator('[data-pe-full-layers]')).toContainText('Frames')
  await expect(delays(root)).toHaveCount(3)
  await expect(delays(root).first()).toHaveValue('100')
  // the canvas shows the current frame only: the first frame alone is red
  await frames(root).first().click()
  await expect.poll(() => colourAt(canvas)).toEqual(RED)
  await frames(root).nth(1).click()
  await expect.poll(() => colourAt(canvas)).toEqual(GREEN)
})

test('Play shows the frames in turn and Pause stops', async ({ page }) => {
  const { root, canvas } = await threeFrames(page)
  // longer frames, so each one is seen
  for (let i = 0; i < 3; i++) {
    await delays(root).nth(i).fill('300')
    await delays(root).nth(i).press('Enter')
  }
  await command(root, 'play').click()
  await expect(command(root, 'pause')).toBeVisible()
  await expect
    .poll(async () => (await sequence(canvas, 2000)).join(' '))
    .toContain(`${RED} ${GREEN} ${BLUE}`)
  await expect(root.locator('.pe-frame-thumb[aria-current="true"]')).toHaveCount(1)
  await command(root, 'pause').click()
  await expect(command(root, 'play')).toBeVisible()
  await expect(root.locator('.pe-frame-thumb[aria-current="true"]')).toHaveCount(0)
  // it shows the current frame again (drawn on the next animation frame, which on a slow
  // machine comes after the button changed) and stays there
  await expect.poll(() => colourAt(canvas)).toEqual(BLUE)
  const still = await sequence(canvas, 700)
  expect(still).toEqual([BLUE.join(',')])
})

test('a delay edited in the strip is saved in the GIF', async ({ page }, testInfo) => {
  const { root } = await threeFrames(page)
  await delays(root).nth(1).fill('250')
  await delays(root).nth(1).press('Enter')
  await expect(delays(root).nth(1)).toHaveValue('250')
  const { bytes } = await saveDownload(page, testInfo, 'frames.gif', 'gif')
  expect(String.fromCharCode(...bytes.subarray(0, 6))).toBe('GIF89a')
  expect(gifDelays(bytes)).toEqual([10, 25, 10])
})

test('Add frame duplicates the current frame', async ({ page }) => {
  const { root, canvas } = await threeFrames(page)
  await frames(root).nth(1).click()
  await command(root, 'add').click()
  await expect(frames(root)).toHaveCount(4)
  // the copy comes right after it and is the current frame
  await expect(frames(root).nth(2)).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => colourAt(canvas)).toEqual(GREEN)
  await frames(root).nth(3).click()
  await expect.poll(() => colourAt(canvas)).toEqual(BLUE)
})

test('Delete frame removes it', async ({ page }) => {
  const { root, canvas } = await threeFrames(page)
  await frames(root).nth(1).click()
  await command(root, 'delete').click()
  await expect(frames(root)).toHaveCount(2)
  await frames(root).nth(0).click()
  await expect.poll(() => colourAt(canvas)).toEqual(RED)
  await frames(root).nth(1).click()
  await expect.poll(() => colourAt(canvas)).toEqual(BLUE)
})

test('dragging a frame reorders the layers and undo restores them', async ({ page }) => {
  const { root, canvas } = await threeFrames(page)
  const from = (await frames(root).nth(0).boundingBox())!
  const to = (await frames(root).nth(2).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 })
  await page.mouse.up()
  // red moved to the end: green, blue, red
  await frames(root).nth(0).click()
  await expect.poll(() => colourAt(canvas)).toEqual(GREEN)
  await frames(root).nth(2).click()
  await expect.poll(() => colourAt(canvas)).toEqual(RED)
  await page.keyboard.press('Control+z')
  await frames(root).nth(0).click()
  await expect.poll(() => colourAt(canvas)).toEqual(RED)
})

test('onion skin shows the next frame on the canvas only', async ({ page }, testInfo) => {
  const { root, canvas } = await threeFrames(page)
  await frames(root).nth(0).click()
  await expect.poll(() => colourAt(canvas)).toEqual(RED)
  await command(root, 'onion').click()
  await expect(command(root, 'onion')).toHaveAttribute('aria-pressed', 'true')
  // the next frame (green) at 30 % over the red; there is no frame before the first
  await expect
    .poll(async () => {
      const [r, g, b] = await colourAt(canvas)
      return Math.abs(r! - 178) <= 3 && Math.abs(g! - 77) <= 3 && b! <= 3
    })
    .toBe(true)
  // the saved file has no onion skin: its first frame is pure red
  const { bytes } = await saveDownload(page, testInfo, 'onion.gif', 'gif')
  const first = await page.evaluate(
    async (data) => {
      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(data)], { type: 'image/gif' }),
      )
      const c = new OffscreenCanvas(bitmap.width, bitmap.height)
      const ctx = c.getContext('2d')!
      ctx.drawImage(bitmap, 0, 0)
      const d = ctx.getImageData(bitmap.width >> 1, bitmap.height >> 1, 1, 1).data
      return [d[0], d[1], d[2]]
    },
    [...bytes],
  )
  expect(first).toEqual(RED)
  await command(root, 'onion').click()
  await expect.poll(() => colourAt(canvas)).toEqual(RED)
})

test('loop off writes a GIF that plays once', async ({ page }, testInfo) => {
  const { root } = await threeFrames(page)
  await expect(command(root, 'loop')).toHaveAttribute('aria-pressed', 'true')
  await expect(command(root, 'times')).toBeVisible()
  const forever = await saveDownload(page, testInfo, 'forever.gif', 'gif')
  expect(forever.bytes.includes(Buffer.from('NETSCAPE2.0'))).toBe(true)
  await command(root, 'loop').click()
  await expect(command(root, 'loop')).toHaveAttribute('aria-pressed', 'false')
  await expect(command(root, 'times')).toHaveCount(0)
  const once = await saveDownload(page, testInfo, 'once.gif', 'gif')
  expect(once.bytes.includes(Buffer.from('NETSCAPE2.0'))).toBe(false)
})

test('Set delay sets every selected frame', async ({ page }) => {
  const { root } = await threeFrames(page)
  await frames(root).nth(0).click()
  await frames(root)
    .nth(2)
    .click({ modifiers: ['ControlOrMeta'] })
  await expect(frames(root).nth(2)).toHaveAttribute('aria-pressed', 'true')
  await command(root, 'set-delay-ms').fill('300')
  await command(root, 'set-delay').click()
  await expect(delays(root).nth(0)).toHaveValue('300')
  await expect(delays(root).nth(1)).toHaveValue('100')
  await expect(delays(root).nth(2)).toHaveValue('300')
  // one undo step
  await page.keyboard.press('Control+z')
  await expect(delays(root).nth(0)).toHaveValue('100')
  await expect(delays(root).nth(2)).toHaveValue('100')
})

test('Flatten frames to layers ends the animation', async ({ page }) => {
  const { root } = await threeFrames(page)
  await command(root, 'flatten').click()
  await expect(strip(root)).toHaveCount(0)
  await expect(root.locator('[data-command="image.layers.animation"]')).not.toHaveAttribute(
    'aria-pressed',
  )
  await expect(root.locator('[data-pe-layer-kind="group"]')).toHaveCount(0)
  // the frames stay as plain layers
  await expect(root.locator('.pe-layers li')).toHaveCount(3)
})

test('Close hides the strip and the Animation button shows it again', async ({ page }) => {
  const { root } = await threeFrames(page)
  const button = root.locator('[data-command="image.layers.animation"]')
  await command(root, 'close').click()
  await expect(strip(root)).toHaveCount(0)
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await button.click()
  await expect(strip(root)).toBeVisible()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(frames(root)).toHaveCount(3)
})

// ---- an APNG and an animated WebP made here: two 8 × 8 frames, red 200 ms then green 300 ms ----

const be32 = (n: number) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}
const le = (n: number, bytes: number) => {
  const b = Buffer.alloc(bytes)
  b.writeUIntLE(n, 0, bytes)
  return b
}

function apng(colours: number[][], delaysMs: number[], size: number, plays: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    return Buffer.concat([be32(data.length), body, be32(crc32(body))])
  }
  const pixels = (rgb: number[]) => {
    const row = Buffer.concat([
      Buffer.from([0]),
      ...Array.from({ length: size }, () => Buffer.from([...rgb, 255])),
    ])
    return deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))
  }
  const ihdr = Buffer.concat([be32(size), be32(size), Buffer.from([8, 6, 0, 0, 0])])
  const parts = [
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('acTL', Buffer.concat([be32(colours.length), be32(plays)])),
  ]
  let seq = 0
  colours.forEach((rgb, i) => {
    const delay = Buffer.alloc(4)
    delay.writeUInt16BE(delaysMs[i]!, 0)
    delay.writeUInt16BE(1000, 2)
    parts.push(
      chunk(
        'fcTL',
        Buffer.concat([
          be32(seq++),
          be32(size),
          be32(size),
          be32(0),
          be32(0),
          delay,
          Buffer.from([0, 0]),
        ]),
      ),
    )
    parts.push(
      i === 0
        ? chunk('IDAT', pixels(rgb))
        : chunk('fdAT', Buffer.concat([be32(seq++), pixels(rgb)])),
    )
  })
  parts.push(chunk('IEND', Buffer.alloc(0)))
  return Buffer.concat(parts)
}

/** a still WebP's image chunks (ALPH, VP8, VP8L): an ANMF frame holds only these, not the browser's VP8X or ICCP */
function imageChunks(still: Buffer): Buffer {
  const kept: Buffer[] = []
  for (let at = 12; at + 8 <= still.length;) {
    const type = still.toString('latin1', at, at + 4)
    const n = still.readUInt32LE(at + 4)
    const end = at + 8 + n + (n % 2)
    if (type === 'ALPH' || type === 'VP8 ' || type === 'VP8L') kept.push(still.subarray(at, end))
    at = end
  }
  return Buffer.concat(kept)
}

/** an animated WebP of the stills (each a WebP file) */
function webpAnim(stills: Buffer[], delaysMs: number[], size: number, plays: number): Buffer {
  const chunk = (type: string, data: Buffer) =>
    Buffer.concat([
      Buffer.from(type, 'latin1'),
      le(data.length, 4),
      data,
      data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0),
    ])
  const body = [
    chunk('VP8X', Buffer.concat([Buffer.from([0x02, 0, 0, 0]), le(size - 1, 3), le(size - 1, 3)])),
    chunk('ANIM', Buffer.concat([le(0, 4), le(plays, 2)])),
    ...stills.map((still, i) =>
      chunk(
        'ANMF',
        Buffer.concat([
          le(0, 3),
          le(0, 3),
          le(size - 1, 3),
          le(size - 1, 3),
          le(delaysMs[i]!, 3),
          Buffer.from([0x02]),
          imageChunks(still),
        ]),
      ),
    ),
  ]
  const data = Buffer.concat([Buffer.from('WEBP', 'latin1'), ...body])
  return Buffer.concat([Buffer.from('RIFF', 'latin1'), le(data.length, 4), data])
}

for (const decoder of [true, false])
  test(
    decoder
      ? 'an APNG and an animated WebP open as frames'
      : 'without ImageDecoder an APNG and an animated WebP open as frames through our readers',
    async ({ page }, testInfo) => {
      test.slow()
      // Safari has no ImageDecoder: our container readers split the frames and the browser decodes each still
      if (!decoder)
        await page.addInitScript(
          () => delete (globalThis as { ImageDecoder?: unknown }).ImageDecoder,
        )
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto('/#/new/image')
      await editor(page, 'image')
      // our own lossless writer: Safari's canvas cannot write WebP and hands back a PNG
      const stills = [RED, GREEN].map(([r, g, b]) => {
        const data = new Uint8ClampedArray(8 * 8 * 4)
        for (let i = 0; i < data.length; i += 4) data.set([r!, g!, b!, 255], i)
        return Buffer.from(webpLossless({ width: 8, height: 8, data }))
      })
      const files = {
        'two.png': apng([RED, GREEN], [200, 300], 8, 0),
        'two.webp': webpAnim(stills, [200, 300], 8, 0),
      }
      // Safari cannot write WebP, so the tab is named after the PNG that Save would write
      // (image-editor.md, Never a wrong label)
      const webpTab = (await browserWritesWebp(page)) ? 'two.webp' : 'two.png'
      for (const [name, bytes] of Object.entries(files)) {
        const path = testInfo.outputPath(name)
        await writeFile(path, bytes)
        await openFile(page, path)
        await expect(page.locator('.tab[aria-selected="true"]')).toContainText(
          name === 'two.webp' ? webpTab : name,
        )
        const root = await editor(page, 'image')
        await expect(frames(root)).toHaveCount(2)
        await expect(delays(root).nth(0)).toHaveValue('200')
        await expect(delays(root).nth(1)).toHaveValue('300')
        // an 8 px picture opens in Pixel art mode (Pixel art › Turned on by itself), whose grid
        // from 800 % crosses the canvas's centre: hidden, so the centre shows the frame's colour
        const grid = root.locator('[data-pe-pixel-grid]')
        await expect(grid).toHaveAttribute('aria-pressed', 'true')
        await grid.click()
        await expect(grid).toHaveAttribute('aria-pressed', 'false')
        // reduced motion: nothing plays until Play is pressed; the canvas shows the first frame
        await expect(command(root, 'play')).toBeVisible()
        await expect.poll(() => colourAt(root.locator('[data-pe-canvas]'))).toEqual(RED)
      }
    },
  )
