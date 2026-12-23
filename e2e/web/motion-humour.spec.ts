// SPDX-License-Identifier: Apache-2.0
// The humour effects in the browser (docs/spec/motion.md, 9.8): an exported deck plays what
// the sampler says (a slam, the page shake, typing dots, glitter, a deep-fry filter, the
// checkerboard transition); an exported website plays its loops and the cursor trail,
// and plays none of it under reduced motion.
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  createDocument,
  createPage,
  createShape,
  createText,
} from '../../packages/artboard/src/utils/factory'
import { samplePage } from '../../packages/artboard/src/animation/sample'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

const fx = (effect: ElementAnimation['effect'], extra: Partial<ElementAnimation> = {}) =>
  ({ effect, duration: 800, delay: 0, trigger: 'auto', order: 0, ...extra }) as ElementAnimation

/** export a document as HTML through the app and unzip it; the folder's index.html */
async function exportHtml(page: Page, testInfo: TestInfo, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Humour.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, doc.kind === 'deck' ? 'slides' : 'design')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const zip = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(zip)
  // a deck or design exports one HTML file by default, a website or app a zip folder
  if (zip.endsWith('.html')) return pathToFileURL(zip).href
  const { unzipSync } = await import('fflate')
  const dir = testInfo.outputPath('site')
  for (const [name, bytes] of Object.entries(unzipSync(new Uint8Array(readFileSync(zip))))) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), bytes)
  }
  return pathToFileURL(join(dir, 'index.html')).href
}

test('humour effects play in an exported deck as the sampler says', async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Humour deck', width: 1280, height: 720 })
  doc.kind = 'deck'
  doc.motion = { seed: 'e2e' }
  const dialog = createShape({
    x: 400,
    y: 200,
    width: 400,
    height: 240,
    animation: fx('popup-slam', { duration: 1000 }),
  })
  const caption = createText({
    text: 'WHEN THE DEMO WORKS',
    x: 100,
    y: 40,
    width: 1000,
    height: 100,
    animation: fx('caption-slam', { duration: 500 }),
  })
  const chat = createShape({
    x: 60,
    y: 560,
    width: 360,
    height: 80,
    animation: fx('chat-pop', { duration: 1300 }),
  })
  const sparkle = createShape({
    x: 900,
    y: 480,
    width: 300,
    height: 200,
    animation: fx('glitter', { duration: 1600, trigger: 'loop' }),
  })
  const fried = createShape({
    x: 900,
    y: 200,
    width: 300,
    height: 200,
    fill: '#cc6633',
    animation: fx('deep-fry', { duration: 1000, trigger: 'loop' }),
  })
  doc.pages[0]!.elements = [dialog, caption, chat, sparkle, fried]
  doc.pages.push({ ...createPage(), transition: { effect: 'checkerboard', duration: 900 } })
  const url = await exportHtml(page, testInfo, doc)

  const shown = await context.newPage()
  await shown.goto(url)
  await shown.waitForTimeout(800)
  // the auto sequence ends with the chat bubble (1300 ms); the loops start there
  for (const t of [100, 180, 400, 1550]) {
    const got = await shown.evaluate((t) => {
      for (const a of document.getAnimations()) a.cancel()
      const w = window as unknown as {
        artboardPlayer: (
          root: Element,
          timeline: unknown,
        ) => { reset(): void; playAuto(): void; seek(t: number): void }
        TIMELINES: unknown[]
      }
      const slide = document.querySelector<HTMLElement>('.artboard-slide.is-current')!
      const p = w.artboardPlayer(slide, w.TIMELINES[0])
      p.reset()
      p.playAuto()
      p.seek(t)
      const style = (id: string) =>
        getComputedStyle(
          [...slide.querySelectorAll<HTMLElement>('[data-el-id]')].find(
            (n) => n.getAttribute('data-el-id') === id,
          )!,
        )
      const ids = [...slide.querySelectorAll<HTMLElement>('[data-el-id]')].map((n) =>
        n.getAttribute('data-el-id'),
      )
      const dialog = style(ids[0]!)
      return {
        scale: dialog.scale === 'none' ? 1 : parseFloat(dialog.scale),
        x: dialog.translate === 'none' ? 0 : parseFloat(dialog.translate),
        shake: getComputedStyle(slide).translate,
        chat: Number(style(ids[2]!).opacity),
        // generated pieces: unseen until their step starts
        pieces: [...slide.querySelectorAll<HTMLElement>('i[aria-hidden]')].reduce(
          (n, i) => n + Number(getComputedStyle(i).opacity),
          0,
        ),
        filter: style(ids[4]!).filter,
      }
    }, t)
    const states = samplePage(doc.pages[0]!, t, { width: 1280, height: 720, seed: 'e2e' })
    const where = `at ${t} ms`
    const slam = states.get(dialog.id)!
    expect(got.scale, where).toBeCloseTo(slam.scale ?? 1, 3)
    expect(got.x, where).toBeCloseTo(slam.x ?? 0, 1)
    const [sx, sy] = states.get(caption.id)!.shake ?? [0, 0]
    const shake = got.shake === 'none' ? [0, 0] : got.shake.split(' ').map(parseFloat)
    expect(shake[0] ?? 0, where).toBeCloseTo(sx, 1)
    expect(shake[1] ?? 0, where).toBeCloseTo(sy, 1)
    expect(got.chat, where).toBeCloseTo(states.get(chat.id)!.opacity ?? 1, 2)
    const pieces = [...states.values()]
      .flatMap((s) => s.pieces ?? [])
      .reduce((n, p) => n + (p.frame.opacity ?? 1), 0)
    expect(got.pieces, where).toBeCloseTo(pieces, 1)
    const fry = states.get(fried.id)!
    if (fry.saturate !== undefined)
      expect(got.filter, where).toContain(`saturate(${Math.round(fry.saturate * 100) / 100})`)
  }

  // the checkerboard: its keyframes travel with the deck that uses it, and it plays
  await shown.keyboard.press('ArrowRight')
  const played = await shown.evaluate(() =>
    document
      .getAnimations()
      .map((a) => (a as CSSAnimation).animationName)
      .filter(Boolean),
  )
  expect(played).toContain('artboard-tr-checkerboard')
  expect(await shown.content()).not.toContain('artboard-tr-blinds-tr{')
})

test('humour effects play in an exported website, and not under reduced motion', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(120_000)
  const doc = createDocument({ name: 'Humour site', width: 1440, height: 1200 })
  doc.kind = 'site'
  doc.motion = { seed: 'e2e' }
  const title = createText({
    text: 'Welcome to my homepage',
    x: 120,
    y: 80,
    width: 1000,
    height: 120,
    animation: fx('wordart-bounce', { duration: 900 }),
  })
  const fresh = createText({
    text: 'NEW!',
    x: 120,
    y: 260,
    width: 200,
    height: 60,
    animation: fx('blink', { duration: 1000, trigger: 'loop' }),
  })
  const band = {
    ...createShape({ x: 0, y: 400, width: 1440, height: 800, fill: '#000080' }),
    animation: fx('cursor-trail', { duration: 600, trigger: 'hover' }),
  }
  doc.pages[0]!.elements = [title, fresh, band]
  const url = await exportHtml(page, testInfo, doc)

  for (const reduced of [false, true]) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: reduced ? 'reduce' : 'no-preference',
    })
    const site = await context.newPage()
    await site.goto(url)
    const blink = () =>
      site.evaluate(() => {
        const el = [...document.querySelectorAll<HTMLElement>('[data-el-id]')][1]!
        return el.getAnimations().map((a) => a.effect!.getTiming().iterations)
      })
    // a humour loop that stops after 5 s: five periods of one second
    if (reduced) {
      await site.waitForTimeout(300)
      expect(await blink()).toEqual([])
    } else await expect.poll(blink).toEqual([5])
    // stars follow the pointer over the band, then fade away; the most at once is kept, as a
    // star lives 600 ms, less than a loaded machine may take to look
    await site.evaluate(() => {
      const seen = window as unknown as { mostStars: number }
      seen.mostStars = 0
      new MutationObserver(() => {
        const stars = document.querySelectorAll('body > i').length
        seen.mostStars = Math.max(seen.mostStars, stars)
      }).observe(document.body, { childList: true })
    })
    await site.mouse.move(300, 600)
    for (let i = 1; i <= 10; i++) {
      await site.mouse.move(300 + i * 40, 600 + i * 10)
      await site.waitForTimeout(60)
    }
    const most = () => site.evaluate(() => (window as unknown as { mostStars: number }).mostStars)
    if (reduced) expect(await most()).toBe(0)
    else {
      await expect.poll(most).toBeGreaterThan(0)
      await expect(site.locator('body > i')).toHaveCount(0)
      expect(await most()).toBeLessThanOrEqual(12)
    }
    // the title has landed: at rest and shown
    await site.waitForTimeout(600)
    const rest = await site.evaluate(() => {
      const cs = getComputedStyle([...document.querySelectorAll<HTMLElement>('[data-el-id]')][0]!)
      return { opacity: cs.opacity, translate: cs.translate, filter: cs.filter }
    })
    expect(rest).toEqual({ opacity: '1', translate: 'none', filter: 'none' })
    await context.close()
  }
})
