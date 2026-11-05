// SPDX-License-Identifier: Apache-2.0
// Embeds and media uploads in the design editor (docs/spec/editors.md, Embeds; Video and
// audio). The embed's site is a made-up https host answered by page.route, so the test
// sees every request to it and needs no network.
// fixtures/generated/clip.webm and tone.wav: ffmpeg test patterns (testsrc, sine).
import { expect, test, type Frame, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fallbackFileApis, repoRoot } from './helpers'

const HOST = 'player.embed-test.example'
const CODE = `<div><iframe width="560" height="315" src="https://${HOST}/embed/abc" title="Test player" allow="autoplay; fullscreen" allowfullscreen></iframe><script src="https://${HOST}/tracker.js"></script></div>`
const clip = resolve(repoRoot, 'fixtures/generated/clip.webm')
const tone = resolve(repoRoot, 'fixtures/generated/tone.wav')

async function newWebsite(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New Website', exact: true }).click()
  const iframe = page.locator('iframe[data-editor-kind="design"]').last()
  await expect(iframe).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return {
    frame: page.frameLocator('iframe[data-editor-kind="design"]').last(),
    inner: (await (await iframe.elementHandle())!.contentFrame())!,
  }
}

test('an embed loads nothing until Preview', async ({ page }, testInfo) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).hostname === HOST) requests.push(request.url())
  })
  await page.route(`https://${HOST}/**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>Test player</title><p id="player">Embedded test player</p>',
    }),
  )
  const { frame, inner } = await newWebsite(page)
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-embed]').click()
  const dialog = frame.locator('[data-embed-dialog]')
  // a page address is refused with the hint to use Share › Embed
  await dialog.locator('[data-embed-code]').fill('https://www.youtube.com/watch?v=abc')
  await dialog.locator('[data-embed-insert]').click()
  await expect(dialog.locator('[data-embed-error="url"]')).toBeVisible()
  await dialog.locator('[data-embed-code]').fill(CODE)
  await dialog.locator('[data-embed-insert]').click()
  await expect(dialog).toHaveCount(0)

  const embed = frame.locator('.artboard-viewport [data-el-type="embed"]')
  await expect(embed).toHaveCount(1)
  await expect(embed.locator('.artboard-embed-placeholder')).toContainText(HOST)
  await expect(embed.locator('iframe')).toHaveCount(0)
  // the thumbnails and the canvas drew it: still nothing from its site
  await page.waitForTimeout(1500)
  expect(requests).toEqual([])

  await embed.locator('[data-embed-preview]').click()
  // the isolated editor frames another site only as a credentialless frame (Chromium);
  // elsewhere Preview says so and offers the address in a new tab (docs/spec/editors.md)
  const framed = await inner.evaluate(
    () => !window.crossOriginIsolated || 'credentialless' in HTMLIFrameElement.prototype,
  )
  if (framed) {
    const player = embed.locator('iframe[data-embed-frame="iframe"]')
    await expect(player).toHaveAttribute('src', `https://${HOST}/embed/abc`)
    await expect(player).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
    await expect(
      frame.frameLocator('.artboard-viewport iframe[data-embed-frame]').locator('#player'),
    ).toHaveText('Embedded test player')
    // the script around the iframe was dropped: only the player loaded
    expect(requests).toEqual([`https://${HOST}/embed/abc`])
  } else {
    const notice = embed.locator('[data-embed-unsupported]')
    await expect(notice).toBeVisible()
    await expect(notice.getByRole('link')).toHaveAttribute('href', `https://${HOST}/embed/abc`)
    await expect(notice.getByRole('link')).toHaveAttribute('target', '_blank')
    await expect(embed.locator('iframe')).toHaveCount(0)
    expect(requests).toEqual([])
  }

  // another selection returns to the placeholder
  await frame.locator('.artboard-viewport').click({ position: { x: 5, y: 5 } })
  await expect(embed.locator('iframe')).toHaveCount(0)

  // the HTML export: a lazy iframe in a responsive wrapper; exporting loads nothing
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const exportDialog = frame.getByRole('dialog', { name: 'Export' })
  await exportDialog.getByTitle('Export as HTML').click()
  await exportDialog.getByRole('button', { name: 'Website folder (.zip)' }).click()
  const next = page.waitForEvent('download')
  await exportDialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const { unzipSync, strFromU8 } = await import('fflate')
  const html = strFromU8(unzipSync(new Uint8Array(await readFile(path)))['index.html']!)
  expect(html).toMatch(
    new RegExp(
      `<div class="artboard-embed-frame"[^>]*style="[^"]*aspect-ratio:[^"]*"><iframe src="https://${HOST.replace(/\./g, '\\.')}/embed/abc"[^>]*loading="lazy"`,
    ),
  )
  expect(html).not.toContain('tracker.js')
  expect(requests).toHaveLength(framed ? 1 : 0)
})

/** Drop files on the canvas, as from the desktop. */
async function dropOnCanvas(inner: Frame, files: { path: string; type: string }[]) {
  const contents = await Promise.all(
    files.map(async (f) => ({
      name: f.path.split(/[\\/]/).pop()!,
      type: f.type,
      bytes: [...(await readFile(f.path))],
    })),
  )
  const transfer = await inner.evaluateHandle((list) => {
    const data = new DataTransfer()
    for (const f of list)
      data.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }))
    return data
  }, contents)
  const viewport = inner.locator('.artboard-viewport')
  const box = (await viewport.boundingBox())!
  await viewport.dispatchEvent('drop', {
    dataTransfer: transfer,
    clientX: box.width / 2,
    clientY: box.height / 2,
  })
}

test('a webm and a wav dropped on the canvas become two media elements', async ({ page }) => {
  const { frame, inner } = await newWebsite(page)
  await dropOnCanvas(inner, [
    { path: clip, type: 'video/webm' },
    { path: tone, type: 'audio/wav' },
  ])
  const media = frame.locator('.artboard-viewport [data-el-type="media"]')
  await expect(media).toHaveCount(2)
  await expect(frame.locator('.artboard-viewport [data-media="video"]')).toHaveCount(1)
  await expect(frame.locator('.artboard-viewport [data-media="audio"]')).toHaveCount(1)
  // the video's first frame is its poster, as Insert › Video makes it
  await expect(frame.locator('.artboard-viewport [data-media="video"] img')).toHaveAttribute(
    'src',
    /^data:image\/jpeg;base64,/,
  )
})

test('uploads list a clip with its badge and insert it as media', async ({ page }) => {
  const { frame } = await newWebsite(page)
  await frame.getByRole('button', { name: 'Uploads', exact: true }).first().click()
  await frame.locator('[data-uploads-input]').setInputFiles([clip, tone])
  await expect(frame.locator('[data-upload="video"] [data-upload-badge]')).toHaveText('Video')
  await expect(frame.locator('[data-upload="audio"] [data-upload-badge]')).toHaveText('Audio')
  await frame.locator('[data-upload="video"]').click()
  await frame.locator('[data-upload="audio"]').click()
  await expect(frame.locator('.artboard-viewport [data-el-type="media"]')).toHaveCount(2)
})
