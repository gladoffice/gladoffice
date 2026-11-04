// SPDX-License-Identifier: Apache-2.0
// A deck exported as HTML keeps its video and audio playable (docs/spec/editors.md,
// Exports): the zip carries the clips, the page plays them with the browser's player,
// at their volume and loop setting, and a clip stops when its slide is left.
import { expect, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createDocument, createPage, createText } from '../../packages/artboard/src/utils/factory'
import { createMedia } from '../../packages/artboard/src/media/media'
import { dropFile, editor, fallbackFileApis, repoRoot } from './helpers'

const dataUrl = (file: string, mime: string) =>
  `data:${mime};base64,${readFileSync(resolve(repoRoot, file)).toString('base64')}`

test('a deck exported as HTML plays its video and audio', async ({ page, context }, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const deck = createDocument({ width: 1280, height: 720, name: 'Media deck' })
  deck.kind = 'deck'
  deck.pages[0]!.elements = [
    {
      ...createMedia({
        kind: 'video',
        src: dataUrl('fixtures/generated/clip.webm', 'video/webm'),
        mimeType: 'video/webm',
        x: 100,
        y: 100,
        width: 640,
        height: 360,
      }),
      loop: true,
      volume: 0.4,
    },
  ]
  const second = createPage('#ffffff')
  second.elements = [
    createMedia({
      kind: 'audio',
      src: dataUrl('fixtures/generated/tone.wav', 'audio/wav'),
      mimeType: 'audio/wav',
    }),
  ]
  deck.pages.push(second)
  await dropFile(
    page,
    'Media.glad',
    Buffer.from(JSON.stringify(deck)),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'slides')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
  await dialog.getByRole('button', { name: 'Website folder (.zip)' }).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const zipPath = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(zipPath)

  // unzip and open the exported page from the files, with nothing of the app around it
  const { unzipSync } = await import('fflate')
  const files = unzipSync(new Uint8Array(readFileSync(zipPath)))
  const dir = testInfo.outputPath('site')
  for (const [name, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), bytes)
  }
  expect(Object.keys(files).filter((n) => /^assets\/\d+\.(webm|wav)$/.test(n))).toHaveLength(2)
  const exported = await context.newPage()
  await exported.goto(pathToFileURL(join(dir, 'index.html')).href)
  const video = exported.locator('.artboard-slide.is-current video')
  await expect(video).toHaveAttribute('src', /^assets\/\d+\.webm$/)
  const settings = await video.evaluate((v: HTMLVideoElement) => ({
    loop: v.loop,
    volume: v.volume,
    controls: v.controls,
  }))
  expect(settings.loop).toBe(true)
  expect(settings.controls).toBe(true)
  expect(settings.volume).toBeCloseTo(0.4, 7)
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)

  // the next slide: the video stops, the audio there plays
  await exported.locator('body').press('ArrowRight')
  await expect(exported.locator('.artboard-slide.is-current audio')).toHaveCount(1)
  expect(await exported.locator('video').evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  const audio = exported.locator('.artboard-slide.is-current audio')
  await audio.evaluate((a: HTMLAudioElement) => a.play())
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0)
})

// docs/spec/editors.md, HTML export language: the text's language, not the interface's
test("a deck exported as HTML declares its text's language", async ({
  page,
  context,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const deck = createDocument({ width: 1280, height: 720, name: 'Arabic deck' })
  deck.kind = 'deck'
  deck.pages[0]!.elements = [
    createText({ text: 'مرحبا بكم في معرض الكتاب السنوي', x: 100, y: 100, width: 800 }),
  ]
  await dropFile(
    page,
    'Arabic.glad',
    Buffer.from(JSON.stringify(deck)),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'slides')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
  await dialog.getByRole('button', { name: 'Website folder (.zip)' }).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const zipPath = testInfo.outputPath('arabic-html.zip')
  await (await next).saveAs(zipPath)
  const { unzipSync } = await import('fflate')
  const files = unzipSync(new Uint8Array(readFileSync(zipPath)))
  const dir = testInfo.outputPath('arabic')
  for (const [name, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), bytes)
  }
  const exported = await context.newPage()
  await exported.goto(pathToFileURL(join(dir, 'index.html')).href)
  const root = await exported.evaluate(() => ({
    lang: document.documentElement.lang,
    dir: document.documentElement.dir,
    page: getComputedStyle(document.querySelector('[data-artboard-page]')!).direction,
  }))
  // the slide keeps the canvas layout; the language and its direction are declared
  expect(root).toEqual({ lang: 'ar', dir: 'rtl', page: 'ltr' })
})
