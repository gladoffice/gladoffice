// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Generate narration from text on the Voice lane's `+` (docs/spec/tts.md, 7): the speech
// dialog is loaded on the click, and its result is one Voice clip and its word-timed
// captions, one undo step.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import type { CaptionCue } from '../../../types'
import { createDocument } from '../../../utils/factory'
import { finishDialog, overlays } from '../../overlays.svelte'
import AddClipMenu from './AddClipMenu.svelte'
import { lastToast } from '../../../../dev/src/toasts'

vi.mock('../../../sound/player', () => ({ previewSound: vi.fn() }))
const dialog = vi.hoisted(() => ({ open: vi.fn() }))
vi.mock('@gladoffice/tts-ui', () => ({ openSpeechDialog: dialog.open }))

/** "Hello there." spoken in 1.5 s */
const result = {
  speech: {
    audio: new Float32Array(36_000).fill(0.1),
    sampleRate: 24_000,
    duration: 1.5,
    /** the WAV file the speech engine writes (its bytes do not matter here) */
    wav: new Uint8Array(44),
    words: [
      { t0: 0.1, t1: 0.5, text: 'Hello' },
      { t0: 0.55, t1: 1.2, text: 'there.' },
    ],
  },
  text: 'Hello there.',
  voice: 'af_maple',
  speed: 1,
  speechLang: 'en' as const,
}

const loadVideo = (cues?: CaptionCue[]) =>
  editor.loadDoc({
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'video',
    ...(cues ? { captions: { cues } } : {}),
  })

beforeEach(() => {
  dialog.open.mockReset()
  dialog.open.mockResolvedValue(result)
})
afterEach(() => {
  overlays.dialog = null
  document.body.replaceChildren()
})

/** the Voice lane's popover at `at`, its narration item pressed */
async function pressNarration(at: number) {
  const onclose = vi.fn()
  const menu = render(AddClipMenu, { lane: 'voice', at, add: vi.fn(), onclose })
  flushSync()
  await fireEvent.click(menu.container.querySelector('[data-voice-narration]')!)
  expect(onclose).toHaveBeenCalled()
  return menu
}

it('Generate narration from text opens the speech dialog and applies the result as one undo step', async () => {
  loadVideo()
  const menu = await pressNarration(2000)
  await vi.waitFor(() => expect(editor.doc.audio).toHaveLength(1))
  expect(dialog.open).toHaveBeenCalledWith(expect.objectContaining({ mode: 'narration' }))
  expect(editor.doc.audio![0]).toMatchObject({
    track: 'voice',
    name: 'Hello there.',
    start: 2000,
    duration: 1500,
  })
  const cue = editor.doc.captions!.cues[0]!
  expect(cue).toMatchObject({ start: 2100, text: 'Hello there.' })
  expect(cue.words?.map((w) => w.text)).toEqual(['Hello', 'there.'])
  editor.undo()
  expect(editor.doc.audio ?? []).toHaveLength(0)
  expect(editor.doc.captions).toBeUndefined()
  menu.unmount()
})

it('overlapping captions are replaced only after the confirmation', async () => {
  const old = [{ id: 'old', start: 1500, end: 2500, text: 'Old line' }]
  loadVideo(old)
  const menu = await pressNarration(2000)
  await vi.waitFor(() => expect(overlays.dialog).not.toBeNull())
  finishDialog('cancel')
  await Promise.resolve()
  expect(editor.doc.audio ?? []).toHaveLength(0)
  expect(editor.doc.captions!.cues).toEqual(old)

  await fireEvent.click(menu.container.querySelector('[data-voice-narration]')!)
  await vi.waitFor(() => expect(overlays.dialog).not.toBeNull())
  finishDialog('replace')
  await vi.waitFor(() => expect(editor.doc.audio).toHaveLength(1))
  expect(editor.doc.captions!.cues.map((c) => c.text)).toEqual(['Hello there.'])
  menu.unmount()
})

it('a dialog that cannot open says so and changes nothing', async () => {
  loadVideo()
  dialog.open.mockRejectedValue(new Error('no speech files'))
  const menu = await pressNarration(0)
  await vi.waitFor(() => expect(dialog.open).toHaveBeenCalled())
  await vi.waitFor(() => expect(lastToast()?.text).toBe('Narration could not be generated.'))
  expect(editor.doc.audio ?? []).toHaveLength(0)
  menu.unmount()
})
