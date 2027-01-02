// SPDX-License-Identifier: Apache-2.0
// Dictate in Docs and Transcribe speech in Audio (docs/spec/stt.md, 9 and 10), with a made
// microphone and a stand-in for the model: no device is opened and nothing is downloaded.
import { expect, test, type Page } from '@playwright/test'
import { writeWav } from '@gladoffice/audio-core/wav'
import type { SttRequest } from '../../packages/stt/src/protocol'
import { dropFile, editor, fallbackFileApis } from './helpers'

// the list of models must come from the route below, not from the service worker
test.use({ serviceWorkers: 'block' })

/** a microphone that hums for a second and is silent for a second, and a model that hears words in it */
function standIns() {
  const tracks: MediaStreamTrack[] = []
  Object.assign(window, { madeTracks: tracks })
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: async () => {
        const context = new AudioContext()
        const buffer = context.createBuffer(1, 2 * context.sampleRate, context.sampleRate)
        const samples = buffer.getChannelData(0)
        for (let i = 0; i < context.sampleRate; i++) samples[i] = 0.3 * Math.sin(i / 20)
        const hum = new AudioBufferSourceNode(context, { buffer, loop: true })
        const out = context.createMediaStreamDestination()
        hum.connect(out)
        hum.start()
        await context.resume()
        tracks.push(...out.stream.getTracks())
        return out.stream
      },
    },
  })
  const Real = Worker
  class Model extends EventTarget {
    onmessage: ((event: MessageEvent) => void) | null = null
    terminate() {}
    postMessage(message: SttRequest) {
      if (message.type !== 'transcribe') return
      const { audio } = message.request
      const loud = audio.some((sample) => Math.abs(sample) > 0.1)
      const text = 'Hello there.'
      const words = [{ text, t0: 0, t1: 500, p: 1 }]
      const transcript = {
        language: 'en',
        duration: audio.length / 16,
        segments: loud ? [{ start: 0, end: 500, text, words }] : [],
      }
      const data = { type: 'result', id: message.id, transcript }
      setTimeout(() => this.onmessage?.(new MessageEvent('message', { data })))
    }
  }
  window.Worker = new Proxy(Real, {
    construct: (target, [url, options]: [string | URL, WorkerOptions?]) =>
      options?.name === 'transcription' ? new Model() : new target(url, options),
  })
}

async function start(page: Page) {
  await fallbackFileApis(page)
  await page.addInitScript(standIns)
  const files = ['vocab.tiktoken', 'vad.onnx', 'encoder.onnx', 'decoder.onnx', 'config.json']
  const listed = files.map((name, i) => {
    const path = `stt/${i < 2 ? '' : 'base/'}${name}`
    return [path, [{ url: `models/made/${path}`, size: 1_000_000, sha256: '0'.repeat(64) }]]
  })
  await page.route('**/downloads.json', async (route) => {
    const list = (await (await route.fetch()).json()) as Record<string, unknown>
    await route.fulfill({ json: { ...list, ...Object.fromEntries(listed) } })
  })
  await page.goto('/')
}

test('Dictate writes what is said at the caret and turns the microphone off', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit',
    'the made microphone does not work there: no sound context starts on Linux, and on macOS no word arrives',
  )
  await start(page)
  await page.locator('.create-card.docs').click()
  const docs = await editor(page, 'docs')
  const content = docs.locator('.editor-scroll .tiptap')
  await content.click()
  await page.keyboard.type('Minutes:')
  await expect(content).toHaveText('Minutes:')

  const dictate = docs.locator('[data-command="home.dictate"]')
  await dictate.click()
  const dialog = docs.locator('[data-transcribe-dialog="dictate"]')
  // the size of the download is said before it starts
  await expect(dialog.locator('[data-transcribe-model]')).toContainText('MB')
  await dialog.locator('[data-transcribe-run]').click()
  await expect(dialog).toHaveCount(0)
  await expect(dictate).toHaveAttribute('aria-pressed', 'true')
  await expect(content).toContainText('Minutes: Hello there. Hello there.')

  await dictate.click()
  await expect(dictate).toHaveAttribute('aria-pressed', 'false')
  const states = await dictate.evaluate(() =>
    (window as unknown as { madeTracks: MediaStreamTrack[] }).madeTracks.map((t) => t.readyState),
  )
  expect(states).toEqual(['ended'])
})

test('Transcribe speech in Audio puts the words in as labels', async ({ page }) => {
  await start(page)
  const hum = Float32Array.from({ length: 16_000 }, (_, i) => 0.3 * Math.sin(i / 8))
  await dropFile(page, 'Talk.wav', Buffer.from(writeWav([hum], 8000)), 'audio/wav')
  const audio = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await expect(audio.locator('.au-track')).toHaveCount(1)
  await audio.locator('[data-command="menu.edit"]').click()
  await audio.locator('[data-command="edit.transcribe"]').click()
  const run = page.locator('[data-transcribe-dialog="transcribe"] [data-transcribe-run]')
  await run.click()
  await expect(audio.locator('.au-label')).toHaveText(['Hello there.'])
  await audio.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(audio.locator('.au-label')).toHaveCount(0)
})
