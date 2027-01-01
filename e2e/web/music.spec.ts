// SPDX-License-Identifier: Apache-2.0
// Music (docs/spec/music.md): the sample score opens, plays, takes an edit and exports
// WAV and gapless MP3; the notation font comes from our own origin.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { unzipSync } from 'fflate'
import { mp3Gapless, mp3Trim } from '../../packages/audio-core/src/sniff'
import { editor, fallbackFileApis, fileMenuItem, openFile } from './helpers'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'

// run from the repository root, as the other suites' fixtures are
const sample = 'fixtures/music/morning-light.gladmusic'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** Requests that leave our own origin (the jsDelivr font host above all). */
function thirdParty(page: Page, origin: string): string[] {
  const seen: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (/^https?:$/.test(url.protocol) && url.origin !== origin) seen.push(request.url())
  })
  return seen
}

/** The RMS level of a 16-bit PCM WAV with its data at byte 44, on a 0–1 scale. */
function wavRms(wav: Buffer): number {
  let sum = 0
  const count = (wav.length - 44) >> 1
  for (let i = 0; i < count; i++) sum += (wav.readInt16LE(44 + 2 * i) / 32_768) ** 2
  return Math.sqrt(sum / count)
}

const ready = (music: Awaited<ReturnType<typeof editor>>) =>
  expect(music.locator('.music-render-state')).toHaveText('Ready', { timeout: 120_000 })

/** WebKit does not scroll SVG glyphs into view; center the baseline in the score scroller. */
async function notePoint(note: Locator) {
  return note.evaluate((node) => {
    const glyph = node as SVGTextElement
    const point = new DOMPoint(Number(glyph.getAttribute('x')) + 4, Number(glyph.getAttribute('y')))
    const score = glyph.closest<HTMLElement>('.music-score')!
    const box = score.getBoundingClientRect()
    const before = point.matrixTransform(glyph.getScreenCTM()!)
    score.scrollTop += before.y - box.top - box.height / 2
    // Firefox's getScreenCTM leaves out the paper's CSS zoom: map the point through the
    // glyph's own box, as the CTM places it and as the page lays it out
    const ctm = glyph.getScreenCTM()!
    const screen = point.matrixTransform(ctm)
    const box2 = glyph.getBBox()
    const a = new DOMPoint(box2.x, box2.y).matrixTransform(ctm)
    const b = new DOMPoint(box2.x + box2.width, box2.y + box2.height).matrixTransform(ctm)
    const shown = glyph.getBoundingClientRect()
    return {
      x: shown.x + ((screen.x - a.x) * shown.width) / (b.x - a.x),
      y: shown.y + ((screen.y - a.y) * shown.height) / (b.y - a.y),
    }
  })
}

async function cursorPoint(music: Awaited<ReturnType<typeof editor>>) {
  const cursor = music.locator('.music-cursor-handle')
  await expect(cursor).toBeVisible()
  await cursor.scrollIntoViewIfNeeded()
  return cursor.evaluate((node) => {
    // A cursor spans every staff: use its visible part when a system is taller than the viewport.
    const box = node.getBoundingClientRect()
    const score = node.closest('.music-score')!.getBoundingClientRect()
    const top = Math.max(box.top, score.top, 0)
    const bottom = Math.min(box.bottom, score.bottom, innerHeight)
    return { x: box.x + box.width / 2, y: (top + bottom) / 2 }
  })
}

test('music Play and Space pause and resume from the visible draggable cursor', async ({
  page,
}) => {
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await ready(music)
  const slider = music.getByRole('slider', { name: 'Playback position' })
  await slider.fill('1.5')
  const destination = await cursorPoint(music)
  await slider.fill('4')
  const play = music.getByRole('button', { name: 'Play', exact: true })
  const pause = music.getByRole('button', { name: 'Pause', exact: true })
  await play.click()
  await expect(pause).toHaveAttribute('title', 'Pause (Space)')
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(4.25)
  await pause.click()
  await expect(play).toHaveAttribute('title', 'Play (Space)')
  const paused = await slider.inputValue()
  const point = await cursorPoint(music)
  await page.waitForTimeout(350)
  expect(await slider.inputValue()).toBe(paused)
  expect(await cursorPoint(music)).toEqual(point)
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(destination.x, destination.y, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Number(await slider.inputValue())).toBeCloseTo(1.5, 1)
  await music.locator('.music-score').focus()
  await page.keyboard.press('Space')
  await expect(pause).toBeVisible()
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(1.75)
  await page.keyboard.press('Space')
  await expect(play).toBeVisible()
  const pausedBySpace = await slider.inputValue()
  await page.waitForTimeout(350)
  expect(await slider.inputValue()).toBe(pausedBySpace)
  await play.click()
  await expect
    .poll(async () => Number(await slider.inputValue()))
    .toBeGreaterThan(Number(pausedBySpace) + 0.25)
  await music.getByRole('button', { name: 'Stop', exact: true }).click()
})

test('music Stop leaves a draggable cursor at the song or loop start', async ({ page }) => {
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await ready(music)
  const slider = music.getByRole('slider', { name: 'Playback position' })
  const stop = music.getByRole('button', { name: 'Stop', exact: true })
  await stop.click()
  await expect(slider).toHaveValue('0')
  await expect(music.locator('.music-cursor-handle')).toBeVisible()
  await slider.fill('1.5')
  const destination = await cursorPoint(music)
  await stop.click()
  await expect(slider).toHaveValue('0')
  const start = await cursorPoint(music)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(destination.x, destination.y, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Number(await slider.inputValue())).toBeCloseTo(1.5, 1)
  await music.getByRole('button', { name: 'Play', exact: true }).click()
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(1.75)
  await stop.click()
  expect(await cursorPoint(music)).toEqual(start)
  await music.getByRole('button', { name: 'Bar 2', exact: true }).click()
  await music.getByRole('button', { name: 'Loop', exact: true }).click()
  await slider.fill('3.5')
  const loopDestination = await cursorPoint(music)
  await music.getByRole('button', { name: 'Play', exact: true }).click()
  await stop.click()
  await expect(slider).toHaveValue('2.5')
  const loopStart = await cursorPoint(music)
  expect(loopStart.x).toBeGreaterThan(start.x)
  await page.mouse.move(loopStart.x, loopStart.y)
  await page.mouse.down()
  await page.mouse.move(loopDestination.x, loopDestination.y, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Number(await slider.inputValue())).toBeCloseTo(3.5, 1)
})

test('music cursor drag shows the destination bar and beat near the pointer', async ({ page }) => {
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await ready(music)
  // the sample opens fitted below 100 % (Zoom and system spacing); the sizes below are at 100 %
  await page.keyboard.press('Control+Alt+Digit1')
  await expect(music.locator('.music-status [data-zoom-percent]')).toHaveText('100%')
  const slider = music.getByRole('slider', { name: 'Playback position' })
  await slider.fill('1.5')
  const first = await cursorPoint(music)
  await slider.fill('3.5')
  const second = await cursorPoint(music)
  await music.getByRole('button', { name: 'Stop', exact: true }).click()
  const start = await cursorPoint(music)
  const handle = music.locator('.music-cursor-handle')
  // the handle's hit area (docs/spec/music/editor.md, Hit areas)
  expect((await handle.boundingBox())!.width).toBe(24)
  const hint = music.locator('.music-seek-hint')
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(first.x, first.y, { steps: 6 })
  await expect(hint).toHaveText('Bar 1 · beat 3')
  const label = (await hint.boundingBox())!
  expect(Math.abs(label.x - first.x)).toBeLessThan(40)
  expect(Math.abs(label.y - first.y)).toBeLessThan(60)
  await expect(slider).toHaveValue('0')
  await page.mouse.move(second.x, second.y, { steps: 6 })
  await expect(hint).toHaveText('Bar 2 · beat 2')
  await page.mouse.up()
  await expect(hint).toHaveCount(0)
  await expect.poll(async () => Number(await slider.inputValue())).toBeCloseTo(3.5, 1)
  // A destination outside the loop reports the clamped position that release will use.
  await music.getByRole('button', { name: 'Bar 2', exact: true }).click()
  await music.getByRole('button', { name: 'Loop', exact: true }).click()
  const loopCursor = await cursorPoint(music)
  await page.mouse.move(loopCursor.x, loopCursor.y)
  await page.mouse.down()
  await page.mouse.move(first.x, first.y, { steps: 6 })
  await expect(hint).toHaveText('Bar 2 · beat 1')
  await page.mouse.up()
  await expect(slider).toHaveValue('2.5')
  await expect(hint).toHaveCount(0)
})

test('music scrubber replaces all previous audio and Stop silences every source', async ({
  page,
}) => {
  // Observe native Web Audio sources while the real Worker renders the sample.
  await page.evaluate(() => {
    const sources = new Map<AudioBufferSourceNode, { from: number; to: number }>()
    ;(window as unknown as { musicSources: typeof sources }).musicSources = sources
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0) {
      // a start that comes too late begins then, and ends as much later
      const from = Math.max(when, this.context.currentTime)
      start.call(this, when, offset)
      sources.set(this, { from, to: from + this.buffer!.duration - offset })
      this.addEventListener('ended', () => sources.delete(this), { once: true })
    }
    const stop = AudioBufferSourceNode.prototype.stop
    AudioBufferSourceNode.prototype.stop = function (when = 0) {
      stop.call(this, when)
      const source = sources.get(this)
      if (when <= this.context.currentTime) sources.delete(this)
      else if (source) source.to = Math.min(source.to, when)
    }
  })
  // a piece over a minute plays in sources scheduled back to back (docs/spec/music.md, Transport):
  // what counts is how many sound at the same moment, now or later
  const atOnce = () =>
    page.evaluate(() => {
      const sources = (
        window as unknown as { musicSources: Map<unknown, { from: number; to: number }> }
      ).musicSources
      const spans = [...sources.values()]
      // a millisecond in, as one starts on the sample the one before ends at
      const sounding = (at: number) => spans.filter(({ from, to }) => from <= at && at < to).length
      return Math.max(0, ...spans.map(({ from }) => sounding(from + 0.001)))
    })
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await music.getByRole('button', { name: 'Play', exact: true }).click()
  await ready(music)
  await expect.poll(atOnce).toBe(1)
  const slider = music.getByRole('slider', { name: 'Playback position' })
  for (const seconds of [4, 8, 12]) {
    await slider.fill(String(seconds))
    await expect(slider).toHaveAttribute(
      'aria-valuetext',
      new RegExp(`^0:${String(seconds).padStart(2, '0')} of `),
    )
    // at once: a source that was left would end by itself meanwhile
    expect(await atOnce()).toBe(1)
  }
  await music.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect.poll(atOnce).toBe(0)
  const paused = Number(await slider.inputValue())
  await music.getByRole('button', { name: 'Play', exact: true }).click()
  await expect.poll(atOnce).toBe(1)
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(paused)
  await music.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect.poll(atOnce).toBe(0)
  await expect(slider).toHaveAttribute('aria-valuetext', /^0:00 of /)
})

test.describe('music AI', () => {
  test.use({ serviceWorkers: 'block' })

  test('the dock in Music answers with music tools', async ({ page }) => {
    const requests = await mockMessages(page, [
      toolReply('music_read', { section: 'a' }),
      toolReply('guide', { topic: 'notes' }),
      textReply('The score is in D major at 96 BPM; setNote edits its notes.'),
    ])
    await openFile(page, sample)
    const music = await editor(page, 'music')
    await configureProvider(page)
    // Music has no AI button of its own: the shell's AI button opens the dock (music/editor.md)
    await expect(music.getByRole('button', { name: 'Open AI assistant', exact: true })).toHaveCount(
      0,
    )
    await page.locator('#ai-button').click()
    const dock = page.locator('#agent-dock')
    await expect(dock).toBeVisible()
    const composer = dock.getByRole('textbox', { name: 'Your message' })
    await expect(composer).toBeFocused()
    expect(requests).toHaveLength(0)
    await composer.fill('Read section a and the notes guide. What is the key and tempo?')
    await composer.press('Enter')
    await expect(dock.getByRole('log', { name: 'Conversation' })).toContainText(
      'The score is in D major at 96 BPM; setNote edits its notes.',
    )
    expect(JSON.parse(requests[0]!).tools.map((tool: { name: string }) => tool.name)).toEqual(
      expect.arrayContaining(['music_read', 'music_apply', 'guide']),
    )
    const results = JSON.parse(requests[2]!).messages.flatMap(
      (message: { content: { type: string; content?: string }[] }) =>
        Array.isArray(message.content)
          ? message.content
              .filter((part) => part.type === 'tool_result')
              .map((part) => part.content)
          : [],
    )
    expect(results.join('\n')).toContain('bar 1 | D')
    expect(results.join('\n')).toContain('setNote')
  })
})

test('music editor opens the sample, plays, edits a note and exports wav and mp3', async ({
  page,
}, testInfo) => {
  // the gapless MP3 export is WebAssembly: about 3.5 minutes in Firefox on a loaded machine
  test.setTimeout(480_000)
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-title')).toHaveText('晨光 Morning Light')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  await expect(music.locator('.music-chord').first()).toHaveText('D')
  await ready(music)

  // every notes track has a staff, and no system runs past the page's edge
  const first = music.locator('.music-system-svg').first()
  await expect(first.locator('[data-track="melody"]').first()).toBeVisible()
  await expect(first.locator('[data-track="low"]').first()).toBeAttached()
  const page_ = (await music.locator('.music-paper').boundingBox())!
  for (const svg of await music.locator('.music-system-svg svg').all()) {
    const box = (await svg.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(page_.x + page_.width + 1)
  }

  // one score: every track on a staff, the drums on one percussion staff
  await expect(music.getByRole('button', { name: 'Accompaniment' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  const full = music.locator('.music-system-svg').first()
  for (const staff of ['melody', 'low', 'pad', 'arp', 'bass', 'drums'])
    await expect(full.locator(`[data-staff="${staff}"]`).first()).toBeAttached()
  await expect(full.locator('[data-staff="kick"]')).toHaveCount(0)
  const fullPage = (await music.locator('.music-paper').boundingBox())!
  for (const svg of await music.locator('.music-system-svg svg').all()) {
    const box = (await svg.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(fullPage.x + fullPage.width + 1)
  }
  // a notehead's glyph baseline is where it sits on the staff; its text box is much taller
  const bassNote = full.locator('[data-staff="bass"] .vf-notehead text').nth(2)
  const bass = await notePoint(bassNote)
  await page.mouse.click(bass.x, bass.y)
  await expect(music.locator('.music-hint')).toContainText('generated from the chords and pattern')

  // bars: a click on a bar number selects it, Shift-click a range; Loop loops them
  const numbers = music.locator('.music-bar-number')
  // the bass click selected its bar: a second click on a selected bar would clear it
  await page.keyboard.press('Escape')
  await numbers.nth(2).click()
  await numbers.nth(4).click({ modifiers: ['Shift'] })
  await expect(music.locator('.music-bar-selected')).toHaveCount(3)
  await music.getByRole('button', { name: 'Loop', exact: true }).click()
  await expect(music.locator('.music-loop-band')).toHaveCount(3)
  await expect(music.locator('.music-bar-number.looped')).toHaveCount(3)
  // bars 3-5 play from 0:05 to 0:12.5 at 96 BPM; past the end the clock wraps back
  await music.getByRole('button', { name: 'Play', exact: true }).click()
  const clockSeconds = async () => {
    const [m, s] = (await music.locator('.music-clock').textContent())!.split(' / ')[0]!.split(':')
    return Number(m) * 60 + Number(s)
  }
  await expect.poll(clockSeconds, { timeout: 30_000 }).toBeGreaterThanOrEqual(11)
  await expect.poll(clockSeconds, { timeout: 30_000 }).toBeLessThanOrEqual(7)
  await music.getByRole('button', { name: 'Stop' }).click()
  await music.getByRole('button', { name: 'Loop', exact: true }).click()
  await expect(music.locator('.music-loop-band')).toHaveCount(0)
  await page.keyboard.press('Escape')

  // play: the cursor appears and the clock moves
  await music.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(music.locator('.music-cursor')).toHaveCount(1, { timeout: 30_000 })
  await expect(music.locator('.music-clock')).not.toHaveText(/^0:00 \//, { timeout: 30_000 })
  await music.getByRole('button', { name: 'Stop' }).click()

  // the score as it opened, to tell the edited export from a stale one
  const unedited = page.waitForEvent('download')
  await fileMenuItem(page, /^WAV \(16-bit\)/, /^Export$/)
  const uneditedPath = testInfo.outputPath('unedited.wav')
  await (await unedited).saveAs(uneditedPath)
  const before = await readFile(uneditedPath)

  // select A's first note (F#5) and move it a step up in D major: G5
  // the intro's two whole rests come first on the melody staff
  const notes = music
    .locator('.music-system-svg')
    .first()
    .locator('[data-track="melody"] .vf-notehead')
  const melody = await notePoint(notes.nth(2).locator('text'))
  await page.mouse.click(melody.x, melody.y)
  await expect(music.locator('.music-status')).toContainText('A, bar 1, note 1: F#5, Quarter note')
  await page.keyboard.press('ArrowUp')
  await expect(music.locator('.music-status')).toContainText('G5, Quarter note')
  await page.keyboard.press('6')
  await expect(music.locator('.music-status')).toContainText('G5, Half note')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(music.locator('.music-status')).toContainText('G5, Quarter note')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await ready(music)

  // export: a 16-bit stereo WAV as long as the piece
  const download = page.waitForEvent('download')
  await fileMenuItem(page, /^WAV \(16-bit\)/, /^Export$/)
  const wav = await download
  const path = testInfo.outputPath('song.wav')
  await wav.saveAs(path)
  expect(wav.suggestedFilename()).toBe('morning-light.wav')
  const bytes = await readFile(path)
  expect(bytes.subarray(0, 4).toString()).toBe('RIFF')
  expect(bytes.readUInt16LE(22)).toBe(2)
  expect(bytes.readUInt16LE(34)).toBe(16)
  const seconds = bytes.readUInt32LE(40) / (44_100 * 4)
  expect(Math.abs(seconds - 71.25)).toBeLessThan(0.625)
  // the music itself, not silence of the right length, and the edited note, not the old one
  expect(wavRms(bytes)).toBeGreaterThan(0.01)
  expect(before.length).toBe(bytes.length)
  expect(before.subarray(44).equals(bytes.subarray(44))).toBe(false)

  const mp3Download = page.waitForEvent('download')
  await fileMenuItem(page, /^MP3/, /^Export$/)
  const mp3 = await mp3Download
  const mp3Path = testInfo.outputPath('song.mp3')
  await mp3.saveAs(mp3Path)
  expect(mp3.suggestedFilename()).toBe('morning-light.mp3')
  const mp3Bytes = await readFile(mp3Path)
  const decoded = await page.evaluate(
    async (values) => {
      const context = new AudioContext({ sampleRate: 44100 })
      try {
        const audio = await context.decodeAudioData(Uint8Array.from(values).buffer)
        let sum = 0
        for (let c = 0; c < audio.numberOfChannels; c++)
          for (const sample of audio.getChannelData(c)) sum += sample * sample
        return {
          seconds: audio.duration,
          channels: audio.numberOfChannels,
          samples: audio.length,
          rms: Math.sqrt(sum / (audio.length * audio.numberOfChannels)),
        }
      } finally {
        await context.close()
      }
    },
    [...mp3Bytes],
  )
  expect(decoded.channels).toBe(2)
  // WebKit's decoder on macOS keeps the encoder's delay and padding, which the file's LAME
  // tag names; the app cuts them as it opens an MP3 (docs/spec/audio.md, Formats)
  const gapless = mp3Gapless(mp3Bytes)
  expect(gapless).toBeDefined()
  const kept = mp3Trim(decoded.samples, gapless!)
  const length = kept ? (kept[1] - kept[0]) / 44100 : decoded.seconds
  expect(Math.abs(length - seconds)).toBeLessThan(0.001)
  // the same music as the WAV: a lossy copy, louder than silence and near the WAV's level
  expect(decoded.rms).toBeGreaterThan(0.01)
  expect(Math.abs(Math.log(decoded.rms / wavRms(bytes)))).toBeLessThan(Math.log(2))
  console.info(
    `${testInfo.project.name} MP3: input ${seconds.toFixed(6)} s, decoded ${decoded.seconds.toFixed(6)} s (${decoded.samples} samples)`,
  )
})

test('music toolbar buttons are never blank at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await ready(music)
  // a score with notes opens to listen on a phone (Phone listen layout): Edit shows the toolbar
  await music.getByRole('button', { name: 'Edit', exact: true }).click()
  const buttons = music.locator('.music-toolbar button')
  expect(await buttons.count()).toBeGreaterThan(10)
  const blank = await buttons.evaluateAll((all) =>
    (all as HTMLElement[])
      .filter((button) => {
        // innerText leaves out labels hidden by display: none
        const icon = [...button.querySelectorAll('svg')].some((svg) => {
          const box = svg.getBoundingClientRect()
          return box.width > 0 && box.height > 0 && getComputedStyle(svg).visibility !== 'hidden'
        })
        return !icon && !button.innerText.trim()
      })
      .map((button) => button.getAttribute('aria-label') || button.title || button.outerHTML),
  )
  expect(blank).toEqual([])
  for (const name of ['Add/Edit chord', 'Add bar', 'Duplicate', 'Delete'])
    await expect(music.getByRole('button', { name, exact: true })).toBeVisible()
})

test('the Transpose popover closes on Escape, a press outside and a second press on its button', async ({
  page,
}) => {
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await ready(music)
  const button = music.getByRole('button', { name: 'Transpose', exact: true })
  const transpose = music.getByRole('dialog', { name: 'Transpose' })
  await button.click()
  await expect(transpose).toBeVisible()
  await expect(transpose).toHaveJSProperty('popover', 'auto')
  // the trigger toggles it: light dismiss and the click do not reopen it
  await button.click()
  await expect(transpose).toHaveCount(0)
  await button.click()
  await expect(transpose).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(transpose).toHaveCount(0)
  // a press outside closes it too
  await button.click()
  await expect(transpose).toBeVisible()
  await music.locator('.music-score').click({ position: { x: 4, y: 4 } })
  await expect(transpose).toHaveCount(0)
})

test('music editor makes no third-party requests', async ({ page, baseURL }) => {
  const outside = thirdParty(page, new URL(baseURL!).origin)
  const fonts: string[] = []
  page.on('request', (request) => {
    if (/bravura.*\.woff2/i.test(request.url())) fonts.push(request.url())
  })
  await page.locator('.create-card.music').click()
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  await ready(music)
  await music.getByRole('button', { name: 'Play', exact: true }).click()
  await music.getByRole('button', { name: 'Stop' }).click()
  expect(fonts.length).toBeGreaterThan(0)
  expect(fonts.every((url) => url.startsWith(new URL(baseURL!).origin))).toBe(true)
  expect(outside).toEqual([])
})

test.describe('music score and lossless exports', () => {
  // the PNG keeps white paper in the dark theme: document content never takes chrome colours
  test.use({ colorScheme: 'dark' })

  test('music editor exports FLAC, a PDF score and score images', async ({ page }, testInfo) => {
    test.setTimeout(900_000)
    // GLADOFFICE_EXPORT_DEMOS: the restored Canon, with its outputs and screenshots kept there
    const demos = process.env.GLADOFFICE_EXPORT_DEMOS
    const source = demos
      ? 'packages/music-library/library/pieces/classical-pachelbel-canon.gladmusic'
      : sample
    const base = demos ? 'classical-pachelbel-canon' : 'morning-light'
    await openFile(page, source)
    const music = await editor(page, 'music')
    await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
    await ready(music)
    if (demos) {
      await expect(music.locator('.music-staff-name').first()).toHaveText('Piano (Violin I)')
      await music.locator('.music-paper').screenshot({ path: `${demos}/score-editor.png` })
      await music.locator('.gladoffice-file-menu-trigger').click()
      await music.getByRole('menuitem', { name: /^Export$/ }).click()
      await expect(music.getByRole('menuitem', { name: /^Score image \(PNG\)/ })).toBeVisible()
      await page.screenshot({ path: `${demos}/export-menu.png` })
      await page.keyboard.press('Escape')
    }
    const saved: Record<string, Buffer> = {}
    let pngPages = 1
    for (const [item, ext] of [
      [/^FLAC \(lossless\)/, 'flac'],
      [/^PDF score/, 'pdf'],
      [/^Score image \(SVG\)/, 'svg'],
      [/^Score image \(PNG\)/, 'png'],
    ] as const) {
      const download = page.waitForEvent('download', { timeout: 240_000 })
      await fileMenuItem(page, item, /^Export$/)
      const file = await download
      // a score image of several pages comes as a zip of one PNG a page
      const name = file.suggestedFilename()
      expect([`${base}.${ext}`, ...(ext === 'png' ? [`${base}.zip`] : [])]).toContain(name)
      const path = demos ? `${demos}/${name}` : testInfo.outputPath(name)
      await file.saveAs(path)
      saved[ext] = await readFile(path)
      expect(saved[ext].length).toBeGreaterThan(1000)
      if (name.endsWith('.zip')) {
        const pages = unzipSync(saved[ext])
        pngPages = Object.keys(pages).length
        saved[ext] = Buffer.from(pages[`${base}-1.png`]!)
      }
    }
    expect(saved.flac!.subarray(0, 4).toString('latin1')).toBe('fLaC')
    expect(saved.pdf!.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    // print spacing: several systems a page (the Canon was 40 pages with the editor's)
    const pages = (await PDFDocument.load(saved.pdf!)).getPageCount()
    expect(pages).toBeGreaterThan(0)
    if (demos) expect(pages).toBeLessThanOrEqual(8)
    expect(pngPages).toBe(pages)
    expect(saved.svg!.toString('utf8')).toMatch(
      /^<\?xml[^>]*>\n<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/,
    )
    expect(saved.png!.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
    // STREAMINFO: 24-bit stereo at the render's rate, as long as the piece
    const info = saved.flac!.subarray(18, 26)
    const rate = (info[0]! << 12) | (info[1]! << 4) | (info[2]! >> 4)
    const channels = ((info[2]! >> 1) & 7) + 1
    const bits = (((info[2]! & 1) << 4) | (info[3]! >> 4)) + 1
    const samples = (info[3]! & 15) * 2 ** 32 + info.readUInt32BE(4)
    expect([rate, channels, bits]).toEqual([44_100, 2, 24])
    expect(samples / rate).toBeGreaterThan(10)
    // the browser decodes the FLAC to that length (the long demo piece is checked by size
    // only); the PNG is white paper at 2x
    const checked = await page.evaluate(
      async ({ flac, png }) => {
        const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
        const image = await createImageBitmap(new Blob([bytes(png)], { type: 'image/png' }))
        const canvas = new OffscreenCanvas(image.width, image.height)
        const draw = canvas.getContext('2d')!
        draw.drawImage(image, 0, 0)
        const corner = [...draw.getImageData(4, 4, 1, 1).data]
        if (!flac) return { width: image.width, corner, samples: 0, channels: 0 }
        const context = new AudioContext({ sampleRate: 44100 })
        try {
          const audio = await context.decodeAudioData(bytes(flac).buffer)
          return {
            width: image.width,
            corner,
            samples: audio.length,
            channels: audio.numberOfChannels,
          }
        } finally {
          await context.close()
        }
      },
      {
        flac: saved.flac!.length < 20_000_000 ? saved.flac!.toString('base64') : '',
        png: saved.png!.toString('base64'),
      },
    )
    if (!demos) expect([checked.samples, checked.channels]).toEqual([samples, 2])
    // a page of the PDF at 2x its width in points (A4 or Letter)
    const paper = (await PDFDocument.load(saved.pdf!)).getPage(0).getWidth()
    expect(checked.width).toBe(Math.round(paper * 2))
    expect(checked.corner).toEqual([255, 255, 255, 255])

    // the PDF opens in GladOffice's own PDF reader
    await openFile(page, demos ? `${demos}/${base}.pdf` : testInfo.outputPath(`${base}.pdf`))
    const reader = await editor(page, 'pdf')
    await expect(reader.getByTestId('page-count')).toContainText(/[1-9]/, { timeout: 60_000 })
    if (demos) {
      await page.waitForTimeout(2000)
      await page.screenshot({ path: `${demos}/pdf-page.png` })
    }
  })
})
