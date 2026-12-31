// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Captions row's menu (docs/spec/video.md, 10): Export subtitles as .srt and .vtt,
// Transcribe speech…, Caption style… and its controls (with what the caption then draws as), Remove all captions.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { CaptionCue } from '../../types'
import { createDocument } from '../../utils/factory'
import { captionLayout, captionStyle } from '../../video/captions'
import { overlays, type MenuItem } from '../overlays.svelte'
import { pickColour, wellColour } from '../../../tests/color'
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import CaptionRow from './CaptionRow.svelte'
import { timeline } from './state.svelte'

const saved = vi.hoisted(() => [] as { blob: Blob; name: string }[])
const busy = vi.hoisted(() => [] as (string | null)[])
type Run = { signal: AbortSignal; onProgress: (p: { stage: 'transcribe'; done: number }) => void }
const stt = vi.hoisted(() => ({
  availability: vi.fn(async (model: string) =>
    model === 'turbo' ? { state: 'missing' } : { state: 'ready', bytes: 66_000_000 },
  ),
  transcribeVideo: vi.fn(async (_doc?: unknown, _request?: unknown, _run?: Run) => ({
    language: 'en',
    cues: [
      {
        start: 500,
        end: 1500,
        text: 'Spoken here',
        words: [
          { t0: 500, t1: 900, text: 'Spoken' },
          { t0: 1000, t1: 1500, text: 'here' },
        ],
      },
    ],
  })),
}))
vi.mock('../../video/transcribe', () => ({ transcribeVideo: stt.transcribeVideo }))
vi.mock('@gladoffice/stt/client', () => ({
  transcriber: { availability: stt.availability },
}))
vi.mock('../config', () => ({
  getEditorConfig: () => ({
    saveExport: vi.fn(async (blob: Blob, name: string) => void saved.push({ blob, name })),
    onBusy: (message: string) => {
      busy.push(message)
      return () => void busy.push(null)
    },
  }),
}))

afterEach(() => {
  saved.length = 0
  busy.length = 0
  document.body.replaceChildren()
})

const CUES: CaptionCue[] = [
  { id: 'a', start: 1000, end: 2500, text: 'Hello there' },
  { id: 'b', start: 3000, end: 4200, text: 'Second line' },
]

function row(cues: CaptionCue[] = CUES) {
  editor.loadDoc({
    ...createDocument({ width: 1920, height: 1080 }),
    name: 'Launch film',
    kind: 'video',
    ...(cues.length ? { captions: { cues: structuredClone(cues) } } : {}),
  })
  timeline.length = 10_000
  timeline.playhead = 0
  const view = render(CaptionRow, { px: (ms: number) => ms / 10, label: 168, ends: [10_000] })
  flushSync()
  return view
}

/** the Captions menu's item `label` (the menu the editor's overlay host draws) */
async function itemOf(view: ReturnType<typeof row>, label: string) {
  await fireEvent.click(view.container.querySelector('[data-caption-menu]')!)
  flushSync()
  const item = overlays.menu?.items.find(
    (i): i is Extract<MenuItem, { label: string }> =>
      i !== 'divider' && 'label' in i && i.label === label,
  )
  expect(item, label).toBeTruthy()
  return item!
}
/** open the Captions menu and press `label` */
async function menu(view: ReturnType<typeof row>, label: string) {
  const item = await itemOf(view, label)
  overlays.menu = null
  item.onClick()
  flushSync()
}

it('Export subtitles (.srt) saves the captions as an SRT file named after the video', async () => {
  const view = row()
  await menu(view, 'Export subtitles (.srt)')
  await vi.waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0]!.name).toBe('Launch film.srt')
  const text = (await saved[0]!.blob.text()).replace(/\r\n/g, '\n')
  expect(text.trim()).toBe(
    [
      '1',
      '00:00:01,000 --> 00:00:02,500',
      'Hello there',
      '',
      '2',
      '00:00:03,000 --> 00:00:04,200',
      'Second line',
    ].join('\n'),
  )
  view.unmount()
})

it('Export subtitles (.vtt) saves a WebVTT file with the same cues', async () => {
  const view = row()
  await menu(view, 'Export subtitles (.vtt)')
  await vi.waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0]!.name).toBe('Launch film.vtt')
  const text = (await saved[0]!.blob.text()).replace(/\r\n/g, '\n')
  expect(text.startsWith('WEBVTT')).toBe(true)
  expect(text).toContain('00:00:01.000 --> 00:00:02.500\nHello there')
  expect(text).toContain('00:00:03.000 --> 00:00:04.200\nSecond line')
  view.unmount()
})

it('the export items are off without captions', async () => {
  const view = row([])
  expect((await itemOf(view, 'Export subtitles (.srt)')).disabled).toBe(true)
  expect((await itemOf(view, 'Export subtitles (.vtt)')).disabled).toBe(true)
  view.unmount()
})

it('Remove all captions empties the row as one undo step', async () => {
  const view = row()
  await menu(view, 'Remove all captions')
  expect(editor.doc.captions?.cues ?? []).toHaveLength(0)
  expect(view.container.querySelectorAll('[data-cue]')).toHaveLength(0)
  editor.undo()
  expect(editor.doc.captions!.cues.map((c) => c.id)).toEqual(['a', 'b'])
  view.unmount()
})

it('Caption style… opens the style popover and shows a caption on the preview stage', async () => {
  const view = row()
  timeline.stopPreview()
  await menu(view, 'Caption style…')
  await tick()
  expect(document.querySelector('[role="dialog"][aria-label="Caption style"]')).toBeTruthy()
  expect(document.querySelector('[data-caption-style]')).toBeTruthy()
  // the playhead shows no caption: the stage moves to the first one
  expect(timeline.playhead).toBe(1000)
  expect(timeline.previewing).toBe(true)
  view.unmount()
})

it('each style control changes the style, one undo step each, and the caption drawn with it', async () => {
  const view = row()
  await menu(view, 'Caption style…')
  await tick()
  const pop = document.querySelector<HTMLElement>('[data-caption-style]')!
  const frame = { width: 1920, height: 1080 }
  const drawn = () => captionLayout(editor.doc, 1500, frame)!.element
  const before = drawn()
  const steps = editor.past.length

  // Size: a share of the frame's short side
  const size = pop.querySelector<HTMLInputElement>('[data-caption-size]')!
  size.value = '8'
  await fireEvent.change(size)
  expect(captionStyle(editor.doc).size).toBeCloseTo(0.08)
  expect(drawn().fontSize).toBe(Math.round(0.08 * 1080))
  expect(drawn().fontSize).not.toBe(before.fontSize)

  // Text color
  await pickColour(pop.querySelector('[data-caption-color]')!, 'Orange')
  expect(captionStyle(editor.doc).color).toBe('#FFC000')
  expect(drawn().color).toBe('#FFC000')

  // Behind the text: a plate is a box colour, an outline a stroke, None neither
  const pick = async (label: string) => {
    const button = [...pop.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find(
      (b) => b.textContent?.trim() === label,
    )!
    await fireEvent.click(button)
  }
  await pick('Outline')
  expect(captionStyle(editor.doc).background).toBe('outline')
  expect(drawn().strokeWidth).toBeGreaterThan(0)
  expect(drawn().backgroundColor).toBeUndefined()
  await pick('None')
  expect(drawn().strokeWidth ?? 0).toBe(0)
  expect(drawn().backgroundColor).toBeUndefined()
  await pick('Plate')
  expect(drawn().backgroundColor).toBeTruthy()

  // Position: top or bottom of the frame
  await pick('Top')
  expect(captionStyle(editor.doc).position).toBe('top')
  expect(drawn().verticalAlign).toBe('top')
  await pick('Bottom')
  expect(drawn().verticalAlign).toBe('bottom')

  expect(editor.past.length - steps).toBe(7)
  view.unmount()
})

it('the Font control sets the captions font, which the caption is drawn in', async () => {
  const view = row()
  await menu(view, 'Caption style…')
  await tick()
  const pop = document.querySelector<HTMLElement>('[data-caption-style]')!
  const was = captionStyle(editor.doc).font
  await fireEvent.click(pop.querySelector<HTMLButtonElement>('button[title="Font family"]')!)
  flushSync()
  const option = await vi.waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>('[data-font-family]')].find(
      (el) => el.getAttribute('data-font-family') !== was,
    )
    if (!found) throw new Error('no font list yet')
    return found
  })
  const family = option.getAttribute('data-font-family')!
  await fireEvent.click(option)
  expect(captionStyle(editor.doc).font).toBe(family)
  expect(captionLayout(editor.doc, 1500, { width: 1920, height: 1080 })!.element.fontFamily).toBe(
    family,
  )
  view.unmount()
})

it('Spoken words and Words to come set readColor and unreadColor', async () => {
  const view = row()
  await menu(view, 'Caption style…')
  await tick()
  const pop = document.querySelector<HTMLElement>('[data-caption-style]')!
  const read = pop.querySelector('[data-caption-read-color]')!
  const unread = pop.querySelector('[data-caption-unread-color]')!
  // absent: both show the text colour, and the style has neither
  expect([wellColour(read), wellColour(unread)]).toEqual(['#ffffff', '#ffffff'])
  expect(captionStyle(editor.doc).readColor).toBeUndefined()
  const steps = editor.past.length
  await pickColour(read, 'Orange')
  await pickColour(unread, 'Blue')
  expect(captionStyle(editor.doc)).toMatchObject({ readColor: '#FFC000', unreadColor: '#0070C0' })
  expect(editor.past.length - steps).toBe(2)
  editor.undo()
  expect(captionStyle(editor.doc).unreadColor).toBeUndefined()
  view.unmount()
})

it('Transcribe speech says so when its dialog cannot be loaded', async () => {
  const toasts: string[] = []
  setToastEmitter(({ text }) => void toasts.push(text))
  vi.doMock('@gladoffice/tts-ui/transcribe', () => {
    throw new Error('Failed to fetch dynamically imported module')
  })
  const view = row([])
  await menu(view, 'Transcribe speech…')
  await vi.waitFor(() => expect(toasts).toEqual(['The speech could not be transcribed.']))
  vi.doUnmock('@gladoffice/tts-ui/transcribe')
  setToastEmitter(null)
  view.unmount()
})

// loaded before the clock of the first test that opens it runs: slow on a busy machine
beforeAll(() => import('@gladoffice/tts-ui/transcribe').then(() => {}), 60_000)

/** Transcribe speech… of a video with a voice clip, its dialog open and checked */
async function transcribeDialog(cues: CaptionCue[] = CUES) {
  const area = document.createElement('div')
  area.dataset.canvasArea = ''
  document.body.append(area)
  const view = row(cues)
  const spoken = { id: 'spoken', track: 'voice', src: 'data:audio/wav;base64,AA==', name: 'Take 1' }
  const clip = { ...spoken, start: 0, duration: 2000, offset: 0, volume: 1, fadeIn: 0, fadeOut: 0 }
  editor.loadDoc({ ...editor.doc, audio: [{ ...clip, loop: false }] } as typeof editor.doc)
  await menu(view, 'Transcribe speech…')
  const run = await vi.waitFor(() => {
    const button = document.querySelector<HTMLButtonElement>('[data-transcribe-run]')
    expect(button?.disabled).toBe(false)
    return button!
  }, 5000)
  return { view, run }
}

const step = () => document.querySelector<HTMLElement>('[data-transcribe-step]')

it('Transcribe speech replaces the captions, one undo step', async () => {
  const { view, run } = await transcribeDialog()
  const steps = editor.past.length
  stt.transcribeVideo.mockClear()
  await fireEvent.click(run)
  // the video has captions: the replacement is confirmed before the work starts
  await vi.waitFor(() => expect(overlays.dialog).toBeTruthy(), 5000)
  expect(document.querySelector('[data-transcribe-dialog]')).toBeNull()
  expect(stt.transcribeVideo).not.toHaveBeenCalled()
  overlays.dialog!.resolve('replace')
  await vi.waitFor(() => expect(editor.doc.captions!.cues).toHaveLength(1))
  expect(stt.transcribeVideo).toHaveBeenCalledWith(
    expect.objectContaining({ kind: 'video' }),
    { model: 'base', traditional: false },
    expect.anything(),
  )
  expect(editor.doc.captions!.cues[0]).toMatchObject({ start: 500, text: 'Spoken here' })
  expect(editor.doc.captions!.cues[0]!.words?.[1]).toMatchObject({ t0: 1000, t1: 1500 })
  expect(editor.past.length - steps).toBe(1)
  await vi.waitFor(() => expect(step()).toBeNull())
  expect(busy).toEqual(['Closing this tab stops the transcription.', null])
  editor.undo()
  expect(editor.doc.captions!.cues.map((c) => c.id)).toEqual(['a', 'b'])
  view.unmount()
})

it('Transcribe speech says when a smaller model did the work of the larger one', async () => {
  const { view, run } = await transcribeDialog([])
  const toasts: string[] = []
  setToastEmitter(({ text }) => void toasts.push(text))
  const result = { ...(await stt.transcribeVideo()), smaller: true }
  stt.transcribeVideo.mockResolvedValueOnce(result)
  await fireEvent.click(run)
  await vi.waitFor(() =>
    expect(toasts.at(-1)).toBe(
      'Transcribed 1 caption\nThe larger model could not run here, so a smaller one did the work.',
    ),
  )
  setToastEmitter(null)
  view.unmount()
})

it('Transcribe speech runs behind the editor, and Cancel stops it', async () => {
  const { view, run } = await transcribeDialog([])
  let heard!: AbortSignal
  stt.transcribeVideo.mockImplementationOnce(
    (_doc, _request, run) =>
      new Promise((_resolve, reject) => {
        const { signal, onProgress } = run!
        heard = signal
        onProgress({ stage: 'transcribe', done: 0.42 })
        signal.addEventListener('abort', () => reject(signal.reason))
      }),
  )
  await fireEvent.click(run)
  await vi.waitFor(() => expect(step()?.textContent).toContain('42%'))
  // choosing it again joins the running one
  await menu(view, 'Transcribe speech…')
  await vi.waitFor(() =>
    expect(document.activeElement?.hasAttribute('data-transcribe-cancel')).toBe(true),
  )
  expect(document.querySelector('[data-transcribe-dialog]')).toBeNull()
  await fireEvent.click(step()!.querySelector('[data-transcribe-cancel]')!)
  await vi.waitFor(() => expect(step()).toBeNull())
  expect(heard.aborted).toBe(true)
  expect(editor.doc.captions).toBeUndefined()
  view.unmount()
})

it('a video changed while it was transcribed asks before its captions go in', async () => {
  const { view, run } = await transcribeDialog([])
  let finish!: () => void
  const result = await stt.transcribeVideo()
  stt.transcribeVideo.mockImplementationOnce(
    () => new Promise((resolve) => (finish = () => resolve(result))),
  )
  await fireEvent.click(run)
  await vi.waitFor(() => expect(finish).toBeTruthy())
  const doc = editor.doc as typeof editor.doc & { audio: { start: number }[] }
  editor.loadDoc({ ...doc, audio: [{ ...doc.audio[0]!, start: 700 }] } as typeof editor.doc)
  finish()
  await vi.waitFor(() => expect(step()?.dataset.transcribeStep).toBe('changed'))
  expect(editor.doc.captions).toBeUndefined()
  await fireEvent.click(step()!.querySelector('[data-transcribe-replace]')!)
  await vi.waitFor(() => expect(editor.doc.captions!.cues).toHaveLength(1))
  view.unmount()
})

it('Transcribe speech offers Retry when the models cannot be checked', async () => {
  stt.availability.mockRejectedValueOnce(new Error('offline'))
  const { view, run } = await transcribeDialog([])
  expect(run.textContent).toContain('Retry')
  await fireEvent.click(run)
  await vi.waitFor(() => expect(run.textContent).toContain('Transcribe'))
  expect(document.querySelector('[data-transcribe-dialog] [role=alert]')).toBeNull()
  view.unmount()
})
