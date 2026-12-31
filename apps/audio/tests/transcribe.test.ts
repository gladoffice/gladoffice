// SPDX-License-Identifier: Apache-2.0
// Transcribe speech… (docs/spec/stt.md, 10): the words of the selection, or of the whole sound,
// as labels in one undo step.
import { expect, it, vi } from 'vitest'
import { readWavLabels } from '@gladoffice/audio-core/wav-labels'
import type { Transcript } from '@gladoffice/stt'
import {
  RATE,
  button,
  click,
  open,
  press,
  ramp,
  selectFrames,
  setup,
  soundFile,
  ui,
} from './harness'

const { openTranscribeDialog, transcribe } = vi.hoisted(() => ({
  openTranscribeDialog: vi.fn(),
  transcribe: vi.fn(),
}))
vi.mock('@gladoffice/tts-ui/transcribe', () => ({ openTranscribeDialog }))
vi.mock('@gladoffice/stt/client', () => ({ transcriber: { transcribe } }))

setup()

const word = (text: string, t0: number, t1: number) => ({ text, t0, t1, p: 1 })
const transcript: Transcript = {
  language: 'en',
  duration: 1000,
  segments: [
    {
      start: 100,
      end: 500,
      text: ' Hello there.',
      words: [word('Hello', 100, 300), word('there.', 300, 500)],
    },
  ],
}
const labels = () =>
  [...ui.host.querySelectorAll('.au-label')].map((label) => label.textContent!.trim())

const start = async () => {
  openTranscribeDialog.mockResolvedValue({ model: 'base', traditional: false, chosen: 'auto' })
  await open(soundFile([ramp(3)]))
}

it('Transcribe speech puts the words of the selection in as labels, one undo step', async () => {
  await start()
  transcribe.mockReset().mockResolvedValue(transcript)
  selectFrames(RATE, 2 * RATE)
  click('edit.transcribe')
  await vi.waitFor(() => expect(labels()).toEqual(['Hello there.']))
  const [request] = transcribe.mock.calls[0]!
  expect(request).toMatchObject({ model: 'base', traditional: false })
  // one second at 16 kHz: the selection alone
  expect(request.audio).toHaveLength(16_000)
  // the label stands where the words are in the whole sound
  const [label] = readWavLabels((await ui.handle!.save()).bytes)
  expect(label).toMatchObject({ at: RATE + 800, text: 'Hello there.' })
  click('quick.undo')
  await vi.waitFor(() => expect(labels()).toEqual([]))
  expect(button('quick.undo')!.disabled).toBe(true)
})

it('Transcribe speech says when a smaller model did the work of the larger one', async () => {
  await start()
  transcribe.mockReset().mockResolvedValue({ ...transcript, instead: 'base' })
  click('edit.transcribe')
  await vi.waitFor(() => expect(labels()).toEqual(['Hello there.']))
  await vi.waitFor(() => expect(ui.host.textContent).toContain('so a smaller one did the work.'))
})

it('Transcribe speech that hears no speech says so and changes nothing', async () => {
  await start()
  transcribe.mockReset().mockResolvedValue({ language: 'en', duration: 3000, segments: [] })
  click('edit.transcribe')
  await vi.waitFor(() => expect(ui.host.textContent).toContain('No speech was heard.'))
  expect(transcribe.mock.calls[0]![0].audio).toHaveLength(48_000)
  expect(button('quick.undo')!.disabled).toBe(true)
})

it('Transcribe speech shows its download and stops on Cancel', async () => {
  await start()
  selectFrames(RATE, 2 * RATE)
  let signal!: AbortSignal
  transcribe.mockReset().mockImplementation((_request, options) => {
    signal = options.signal
    options.onProgress({ stage: 'download', loaded: 1, total: 4 })
    return new Promise(() => {})
  })
  click('edit.transcribe')
  await vi.waitFor(() => expect(ui.host.textContent).toMatch(/Downloading the speech model….*25/s))
  // the sound stays as it is heard: the keys edit no more than the buttons
  press('Delete')
  expect(button('quick.undo')!.disabled).toBe(true)
  const cancel = [...ui.host.querySelectorAll('button')].find(
    (b) => b.textContent!.trim() === 'Cancel',
  )!
  cancel.click()
  await vi.waitFor(() => expect(signal.aborted).toBe(true))
  await vi.waitFor(() => expect(ui.host.textContent).not.toContain('Downloading'))
  expect(ui.host.textContent).not.toContain('did not')
  expect(labels()).toEqual([])
})
