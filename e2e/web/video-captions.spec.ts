// SPDX-License-Identifier: Apache-2.0
// A video's captions in the browser (docs/spec/video.md, 10): the Captions row (add, edit,
// trim, undo), an imported SRT on the preview stage at its times, and the video export
// with the captions burned in and an SRT file beside it.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import { readSubtitles } from '@gladoffice/subtitles-core'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureVideo,
  featureVideoOff,
  repoRoot,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.skip(!featureVideo, featureVideoOff)

/** Mediabunny's browser bundle, put into the test page to read the exported file back */
const MEDIABUNNY = readFileSync(
  join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  'utf8',
)

// the bundle goes in as an inline script, which the app's own CSP (a production build) forbids
test.use({ bypassCSP: true })

const SRT =
  '1\r\n00:00:01,000 --> 00:00:02,000\r\nHello there\r\n\r\n' +
  '2\r\n00:00:02,500 --> 00:00:03,000\r\nSecond line\r\n'

/** a dark video of two scenes (2 s and 2 s), optionally with captions */
function video(captions?: ArtboardDocument['captions']): ArtboardDocument {
  const doc = createDocument({ name: 'Captioned', width: 1920, height: 1080 })
  doc.kind = 'video'
  const first = doc.pages[0]!
  first.background = '#202020'
  first.advanceAfter = 2000
  first.elements = [
    createShape({ id: 'box', x: 100, y: 100, width: 300, height: 300, fill: '#3050a0' }),
  ]
  const second = createPage('#202020')
  second.advanceAfter = 2000
  second.transition = { effect: 'fade', duration: 500 }
  doc.pages.push(second)
  if (captions) doc.captions = captions
  return doc
}

async function open(page: Page, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, `${doc.name}.glad`, gladBytes(doc), GLAD_MIME)
  return editor(page, 'design')
}

/** drag a handle by `dx` px in a few moves */
async function dragBy(page: Page, handle: Locator, dx: number) {
  const box = (await handle.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= 5; i++) await page.mouse.move(x + (dx * i) / 5, y)
  await page.mouse.up()
}

/** the playhead moved to `ms` by a click on the ruler (the default zoom: 80 px a second) */
async function seek(page: Page, ruler: Locator, ms: number) {
  // a click, not the box read once: the timeline takes its height a frame after it opens
  await ruler.click({ position: { x: (ms * 80) / 1000, y: 5 } })
}

test.describe('video captions', () => {
  test('adding, editing and trimming a cue on the Captions row', async ({ page }) => {
    const frame = await open(page, video())
    const timeline = frame.locator('[data-video-timeline]')
    const row = timeline.locator('[data-caption-row]')
    await expect(row).toBeVisible()
    await seek(page, timeline.locator('[data-ruler]'), 500)
    await page.keyboard.press('Escape')
    // + adds a two-second cue at the playhead and opens its text
    await row.locator('[data-add-caption]').click()
    const editorBox = row.locator('[data-cue-editor]')
    await expect(editorBox).toBeFocused()
    await editorBox.fill('Hello there')
    await editorBox.press('Enter')
    const cue = row.locator('[data-cue]').first()
    await expect(cue).toHaveAttribute('aria-label', /from 0\.5 s to 2\.5 s: Hello there/)
    // the end edge 40 px left (half a second at 80 px a second): the cue ends earlier
    await dragBy(page, cue.locator('[data-cue-trim="end"]'), -40)
    await expect(cue).toHaveAttribute('data-cue-end', '2000')
    // double-click edits in place
    await cue.dblclick()
    await row.locator('[data-cue-editor]').fill('Hi')
    await row.locator('[data-cue-editor]').press('Enter')
    await expect(cue).toHaveAttribute('aria-label', /: Hi$/)
    // each change is one undo step
    await page.keyboard.press('ControlOrMeta+z')
    await expect(cue).toHaveAttribute('aria-label', /: Hello there$/)
    await page.keyboard.press('ControlOrMeta+z')
    await expect(cue).toHaveAttribute('data-cue-end', '2500')
    // Delete removes it
    await cue.focus()
    await page.keyboard.press('Delete')
    await expect(row.locator('[data-cue]')).toHaveCount(0)
  })

  test('an imported SRT shows in the preview at its times', async ({ page }) => {
    const frame = await open(page, video())
    const timeline = frame.locator('[data-video-timeline]')
    const row = timeline.locator('[data-caption-row]')
    await row.locator('[data-caption-import]').setInputFiles({
      name: 'subs.srt',
      mimeType: 'application/x-subrip',
      buffer: Buffer.from(SRT),
    })
    await expect(row.locator('[data-cue]')).toHaveCount(2)
    const ruler = timeline.locator('[data-ruler]')
    const caption = frame.locator('[data-preview-stage] [data-preview-caption]')
    await seek(page, ruler, 1500)
    await expect(caption).toContainText('Hello there')
    // across the cut and in the second scene's transition
    await seek(page, ruler, 2700)
    await expect(caption).toContainText('Second line')
    await seek(page, ruler, 3500)
    await expect(caption).toHaveCount(0)
    // a second import asks before it replaces them
    await row.locator('[data-caption-import]').setInputFiles({
      name: 'other.vtt',
      mimeType: 'text/vtt',
      buffer: Buffer.from('WEBVTT\n\n00:00.000 --> 00:01.000\nOnly one\n'),
    })
    // the question is the editor's own, inside its frame
    await frame.getByRole('button', { name: 'Replace', exact: true }).click()
    await expect(row.locator('[data-cue]')).toHaveCount(1)
  })

  test('Spoken words and Words to come colour a word-timed cue', async ({ page }) => {
    const frame = await open(
      page,
      video({
        cues: [
          {
            id: 'a',
            start: 1000,
            end: 3000,
            text: 'One two',
            words: [
              { t0: 1000, t1: 1400, text: 'One' },
              { t0: 2000, t1: 2400, text: 'two' },
            ],
          },
        ],
      }),
    )
    const timeline = frame.locator('[data-video-timeline]')
    // between the words: "One" spoken, "two" to come
    await seek(page, timeline.locator('[data-ruler]'), 1600)
    const caption = frame.locator('[data-preview-stage] [data-preview-caption]')
    await expect(caption).toContainText('One two')
    await timeline.locator('[data-caption-menu]').click()
    await frame.getByRole('menuitem', { name: 'Caption style…' }).click()
    const style = frame.locator('[data-caption-style]')
    const read = style.locator('[data-caption-read-color]')
    const unread = style.locator('[data-caption-unread-color]')
    // absent: both show the text colour
    await expect(read).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(unread).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(read).toHaveCSS('cursor', 'pointer')
    // the shared colour field: its well opens the palette, a swatch picks
    const pickSwatch = async (well: typeof read, name: string) => {
      await well.click()
      // the well's own field (`..` is its .menu-select)
      await well
        .locator('..')
        .locator('.gcp-standard-row')
        .getByRole('gridcell', { name, exact: true })
        .click()
    }
    await pickSwatch(read, 'Orange')
    await pickSwatch(unread, 'Blue')
    const colours = () =>
      caption.evaluate((n) =>
        [...n.querySelectorAll('span')]
          .filter((s) => s.textContent?.trim() && !s.querySelector('span'))
          .map((s) => `${s.textContent!.trim()} ${getComputedStyle(s).color}`),
      )
    await expect.poll(colours).toContain('One rgb(255, 192, 0)')
    await expect.poll(colours).toContain('two rgb(0, 112, 192)')
  })

  test('a video exports with burned-in captions and an SRT file', async ({ page }, testInfo) => {
    test.skip(
      test.info().project.name === 'webkit',
      'WebKit in Playwright cannot decode the video back',
    )
    test.setTimeout(240_000)
    const doc = video({
      cues: [{ id: 'a', start: 1000, end: 3000, text: 'Burned in' }],
      style: { size: 0.1, background: 'plate', color: '#FFFFFF' },
    })
    const frame = await open(page, doc)
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Export video/ }).click()
    const dialog = frame.getByRole('dialog', { name: 'Export' })
    await dialog.getByTitle('Export as Video').click()
    for (const label of ['WebM', '720p', '30 fps'])
      await dialog.getByRole('button', { name: label, exact: true }).click()
    // Captions are on by default; the subtitle file is asked for
    await expect(dialog.getByTestId('export-captions')).toBeChecked()
    await dialog.getByTestId('export-subtitles').locator('xpath=..').click()
    const downloads: string[] = []
    const saved = new Promise<void>((resolve) => {
      page.on('download', async (d) => {
        const path = testInfo.outputPath(d.suggestedFilename())
        await d.saveAs(path)
        downloads.push(path)
        if (downloads.length === 2) resolve()
      })
    })
    await dialog.getByRole('button', { name: 'Export', exact: true }).click()
    await saved
    const webm = downloads.find((p) => p.endsWith('.webm'))!
    const srt = downloads.find((p) => p.endsWith('.srt'))!
    // a player loads a name that starts with the film's, on top of the burned captions
    expect(basename(srt)).toMatch(/^subtitles-/)
    expect(readSubtitles(readFileSync(srt, 'utf8'))).toEqual([
      { start: 1000, end: 3000, text: 'Burned in' },
    ])
    // the caption's band (the bottom of the frame, centred) is bright only while it shows
    const light = await brightness(page, readFileSync(webm), [500, 1500, 2600, 3500])
    expect(light[1]! - light[0]!).toBeGreaterThan(15)
    expect(light[2]! - light[0]!).toBeGreaterThan(15)
    expect(Math.abs(light[3]! - light[0]!)).toBeLessThan(6)
  })
})

/** the mean luminance of the caption's band in the exported video at each time (ms) */
async function brightness(page: Page, bytes: Buffer, times: number[]): Promise<number[]> {
  await page.addScriptTag({ content: MEDIABUNNY })
  return page.evaluate(
    async ({ b64, times }) => {
      const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
      const bin = atob(b64)
      const data = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
      const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
      const track = (await input.getPrimaryVideoTrack())!
      const sink = new mb.CanvasSink(track)
      const out: number[] = []
      for (const t of times) {
        const canvas = (await sink.getCanvas(t / 1000))!.canvas as HTMLCanvasElement
        const ctx = canvas.getContext('2d')!
        // 720p: the band from 80 % to 95 % of the height, the middle third of the width
        const w = canvas.width
        const h = canvas.height
        const d = ctx.getImageData(
          Math.round(w / 3),
          Math.round(h * 0.8),
          Math.round(w / 3),
          Math.round(h * 0.15),
        ).data
        let sum = 0
        for (let i = 0; i < d.length; i += 4)
          sum += 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!
        out.push(sum / (d.length / 4))
      }
      return out
    },
    { b64: bytes.toString('base64'), times },
  )
}
