// SPDX-License-Identifier: Apache-2.0
// The speech dialog's states (docs/spec/tts.md, 6): missing, download, progress, Cancel,
// Retry, Preview and Generate, against a stubbed engine.
import { fireEvent, render, screen } from '@testing-library/svelte'
import { tick } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SpeakOptions, SpeakRequest, SpeechAvailability, SpeechChunk } from '@gladoffice/tts'

const engine = vi.hoisted(() => ({
  availability: vi.fn<() => Promise<SpeechAvailability>>(),
  speak: vi.fn<(r: SpeakRequest, o?: SpeakOptions) => AsyncIterable<SpeechChunk>>(),
  speakAll: vi.fn(),
  prepareRobot: vi.fn(),
}))
vi.mock('@gladoffice/tts/client', () => ({
  speech: {
    voices: [
      { id: 'zf_001', lang: 'zh', gender: 'female' },
      { id: 'zm_010', lang: 'zh', gender: 'male' },
      { id: 'af_maple', lang: 'en', gender: 'female' },
      { id: 'robot', gender: 'male' },
    ],
    prepareRobot: engine.prepareRobot,
    availability: engine.availability,
    speak: engine.speak,
    speakAll: engine.speakAll,
    storedBytes: async () => 0,
    removeStored: async () => {},
  },
}))
const played = vi.hoisted(() => ({ calls: [] as Float32Array[], stop: vi.fn() }))
vi.mock('../src/play', () => ({
  playMono: (audio: Float32Array) => {
    played.calls.push(audio)
    return { stop: played.stop, ended: new Promise(() => {}) }
  },
}))
vi.mock('@gladoffice/platform/yield-to-main', () => ({ nextPaint: () => Promise.resolve() }))

import SpeechDialog from '../src/SpeechDialog.svelte'

const RESULT = { audio: new Float32Array(240), sampleRate: 24000, duration: 0.01, words: [] }
const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' })
/** a promise the test settles, rejecting with AbortError when `signal` fires */
function pending<T>(signal?: AbortSignal) {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((a, b) => {
    resolve = a
    reject = b
  })
  signal?.addEventListener('abort', () => reject(abortError()))
  return { promise, resolve, reject }
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await tick()
  await new Promise((r) => setTimeout(r, 0))
  await tick()
}

let onDone: ReturnType<typeof vi.fn<(result: unknown) => void>>
beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
  onDone = vi.fn<(result: unknown) => void>()
  played.calls = []
  played.stop.mockReset()
  engine.availability.mockResolvedValue({ state: 'ready', bytes: 1 })
  engine.speakAll.mockReset()
  engine.speak.mockReset()
})
afterEach(() => vi.clearAllMocks())

const open = async (
  props: { text?: string; lang?: string; mode?: 'narration' | 'insert' } = {},
) => {
  const view = render(SpeechDialog, {
    mode: props.mode ?? 'insert',
    lang: props.lang ?? 'en',
    text: props.text ?? 'Hello there. How are you?',
    colours: '',
    returnFocus: undefined,
    onDone,
  })
  await settle()
  return view
}
const q = <T extends Element>(selector: string) => document.querySelector<T>(selector)!

it('a build without speech files says so and offers only Cancel', async () => {
  engine.availability.mockResolvedValue({ state: 'missing' })
  await open()
  expect(q('[data-speech-missing]').textContent).toContain('not available in this build')
  expect(q('[data-speech-generate]')).toBeNull()
  expect(q('[data-speech-preview]')).toBeNull()
  await fireEvent.click(q('[data-speech-cancel]'))
  expect(onDone).toHaveBeenCalledWith(null)
})

it('the first use shows the download size', async () => {
  engine.availability.mockResolvedValue({ state: 'download', bytes: 120_000_000 })
  await open()
  expect(q('[data-speech-download]').textContent).toMatch(/one-time download of 120\s?MB/)
  expect(q('[data-speech-dialog]').getAttribute('data-speech-dialog')).toBe('insert')
  expect(screen.getByText('Insert speech')).toBeTruthy()
})

it('generating downloads first with a progress bar, then resolves the speech', async () => {
  engine.availability.mockResolvedValue({ state: 'download', bytes: 100_000_000 })
  let options: SpeakOptions | undefined
  const work = pending<typeof RESULT>()
  engine.speakAll.mockImplementation((_r: SpeakRequest, o: SpeakOptions) => {
    options = o
    return work.promise
  })
  await open({ mode: 'narration' })
  await fireEvent.click(q('[data-speech-generate]'))
  await settle()
  expect(q('[data-speech-step]').getAttribute('data-speech-step')).toBe('downloading')
  options!.onDownload!({ loaded: 42, total: 100 })
  await settle()
  expect(q<HTMLProgressElement>('[data-speech-progress]').value).toBe(42)
  expect(q('[data-speech-step]').textContent).toContain('Downloading… 42%')
  options!.onDownload!({ loaded: 100, total: 100 })
  await settle()
  expect(q('[data-speech-step]').getAttribute('data-speech-step')).toBe('generating')
  work.resolve(RESULT)
  await settle()
  expect(onDone).toHaveBeenCalledWith({
    speech: RESULT,
    text: 'Hello there. How are you?',
    voice: 'af_maple',
    speed: 1,
    speechLang: 'en',
  })
})

it('Cancel during the download stops it and keeps the dialog as it was', async () => {
  engine.availability.mockResolvedValue({ state: 'download', bytes: 100_000_000 })
  let signal: AbortSignal | undefined
  engine.speakAll.mockImplementation((_r: SpeakRequest, o: SpeakOptions) => {
    signal = o.signal
    return pending(o.signal).promise
  })
  await open()
  await fireEvent.click(q('[data-speech-generate]'))
  await settle()
  expect(q<HTMLTextAreaElement>('[data-speech-text]').disabled).toBe(true)
  await fireEvent.click(q('[data-speech-cancel]'))
  await settle()
  expect(signal!.aborted).toBe(true)
  expect(onDone).not.toHaveBeenCalled()
  expect(q('[data-speech-step]').getAttribute('data-speech-step')).toBe('idle')
  expect(q('[data-speech-download]')).toBeTruthy()
  expect(q<HTMLTextAreaElement>('[data-speech-text]').disabled).toBe(false)
})

it('a failed download says so and Retry tries again', async () => {
  engine.availability.mockResolvedValue({ state: 'download', bytes: 100_000_000 })
  engine.speakAll.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(RESULT)
  await open()
  await fireEvent.click(q('[data-speech-generate]'))
  await settle()
  expect(q('[data-speech-failure]').textContent).toContain('The download failed')
  await fireEvent.click(q('[data-speech-retry]'))
  await settle()
  expect(engine.speakAll).toHaveBeenCalledTimes(2)
  expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ speech: RESULT }))
})

it('a file list that cannot be fetched says the download failed and Retry asks again', async () => {
  engine.availability
    .mockReset()
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce({ state: 'download', bytes: 100_000_000 })
  await open()
  expect(q('[data-speech-missing]')).toBeNull()
  expect(q('[data-speech-failure]').textContent).toContain('The download failed')
  expect(q('[data-speech-generate]')).toBeNull()
  await fireEvent.click(q('[data-speech-retry]'))
  await settle()
  expect(engine.availability).toHaveBeenCalledTimes(2)
  expect(engine.speakAll).not.toHaveBeenCalled()
  expect(q('[data-speech-failure]')).toBeNull()
  expect(q('[data-speech-download]').textContent).toMatch(/100\s?MB/)
  expect(q('[data-speech-generate]')).toBeTruthy()
})

it("the default voice follows the text's language until one is picked", async () => {
  await open({ text: '' })
  // the shared Select: its trigger's value is the voice, its rows grouped by language
  const select = q<HTMLButtonElement>('[data-speech-voice]')
  const text = q<HTMLTextAreaElement>('[data-speech-text]')
  expect(select.value).toBe('af_maple')
  await fireEvent.input(text, { target: { value: '你好，世界。' } })
  await settle()
  expect(select.value).toBe('zf_001')
  await fireEvent.click(select)
  expect(
    [...document.querySelectorAll('[role="listbox"] [role="group"]')].map((g) =>
      g.getAttribute('aria-label'),
    ),
  ).toEqual(['Chinese', 'English'])
  await fireEvent.click(q('[role="option"][data-value="zm_010"]'))
  await fireEvent.input(text, { target: { value: 'Hello' } })
  await settle()
  expect(select.value).toBe('zm_010')
})

async function pickRobot() {
  await fireEvent.click(q('[data-speech-voice]'))
  const rows = [...document.querySelectorAll('[role="listbox"] [role="option"]')]
  expect(rows.at(-1)!.getAttribute('data-value')).toBe('robot')
  await fireEvent.click(rows.at(-1)!)
  await settle()
}

it('with Robot voice there is no download notice and Generate works at once', async () => {
  engine.availability.mockResolvedValue({ state: 'download', bytes: 100_000_000 })
  const work = pending<typeof RESULT>()
  engine.speakAll.mockReturnValueOnce(work.promise)
  await open()
  expect(q('[data-speech-download]').textContent).toContain('Robot voice needs no download.')
  // loaded while there is a connection, so it is there when the download fails
  expect(engine.prepareRobot).toHaveBeenCalledOnce()
  await pickRobot()
  expect(q('[data-speech-download]')).toBeNull()
  await fireEvent.click(q('[data-speech-generate]'))
  await tick()
  expect(q('[data-speech-step]').getAttribute('data-speech-step')).toBe('generating')
  work.resolve(RESULT)
  await settle()
  expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ voice: 'robot' }))
})

it('Robot voice can be chosen after a failed download and without a connection', async () => {
  engine.availability.mockReset().mockRejectedValue(new TypeError('Failed to fetch'))
  engine.speakAll.mockResolvedValueOnce(RESULT)
  await open()
  expect(q('[data-speech-failure]')).toBeTruthy()
  await pickRobot()
  expect(q('[data-speech-failure]')).toBeNull()
  await fireEvent.click(q('[data-speech-generate]'))
  await settle()
  expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ speech: RESULT, voice: 'robot' }))
})

it('Preview speaks and plays the first sentence only', async () => {
  const chunk = { audio: new Float32Array(10), sampleRate: 24000, start: 0, words: [] }
  engine.speak.mockImplementation(async function* () {
    yield chunk
    yield { ...chunk, start: 1 }
  })
  await open()
  await fireEvent.click(q('[data-speech-preview]'))
  await settle()
  expect(engine.speak.mock.calls[0]![0]).toMatchObject({ text: 'Hello there.', voice: 'af_maple' })
  expect(played.calls).toEqual([chunk.audio])
  expect(q('[data-speech-preview]').textContent).toBe('Stop')
  await fireEvent.click(q('[data-speech-preview]'))
  expect(played.stop).toHaveBeenCalled()
  expect(onDone).not.toHaveBeenCalled()
})

it('generating shows its step at once and Cancel stops it', async () => {
  let signal: AbortSignal | undefined
  engine.speakAll.mockImplementation((_r: SpeakRequest, o: SpeakOptions) => {
    signal = o.signal
    return pending(o.signal).promise
  })
  await open()
  const speed = q<HTMLInputElement>('[data-speech-speed]')
  await fireEvent.input(speed, { target: { value: '1.5' } })
  await fireEvent.click(q('[data-speech-generate]'))
  await tick()
  expect(q('[data-speech-step]').getAttribute('data-speech-step')).toBe('generating')
  expect(q('[data-speech-step]').textContent).toContain('Generating speech…')
  await settle()
  expect(engine.speakAll.mock.calls[0]![0]).toMatchObject({ speed: 1.5, lang: 'en' })
  await fireEvent.click(q('[data-speech-cancel]'))
  await settle()
  expect(signal!.aborted).toBe(true)
  expect(q('[data-speech-failure]')).toBeNull()
  expect(onDone).not.toHaveBeenCalled()
})

it('Cancel and Escape resolve null', async () => {
  await open()
  await fireEvent.keyDown(q('dialog'), { key: 'Escape' })
  expect(onDone).toHaveBeenCalledWith(null)
})
