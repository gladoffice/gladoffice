// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { newScore, serialize } from '@gladoffice/music-core'
import { SoundOutputError } from '@gladoffice/platform/sound-output'
import type { EditorContext } from '@gladoffice/platform'
import { mountEditor } from '../src'
import HumRecord from '../src/hum/HumRecord.svelte'
import { MusicController } from '../src/controller.svelte'
import { en, translate, type MusicKey } from '../src/strings'
import type { HumAudio, HumTake } from '../src/hum/record'

/** where the take goes, as the toolbar takes it when Record melody is pressed */
const humTargetAt = (controller: MusicController) => controller.recordTarget()

const { startHumTake } = vi.hoisted(() => ({ startHumTake: vi.fn<() => Promise<HumTake>>() }))
vi.mock('../src/hum/record', () => ({ MAX_TAKE_SECONDS: 120, startHumTake }))
const { offline } = vi.hoisted(() => ({ offline: { now: false } }))
vi.mock('@gladoffice/music-core', async (original) => {
  const core = await original<typeof import('@gladoffice/music-core')>()
  const loadLateOps = async () => {
    if (offline.now) throw new Error('offline')
    await core.loadLateOps()
  }
  return { ...core, loadLateOps }
})

const RATE = 16_000
/** A sung line on the beat at 120 BPM: a voice-like tone per quarter, a breath between. */
function sung(pitches: number[]): HumAudio {
  const quarter = 0.5
  const samples = new Float32Array(Math.round((pitches.length * quarter + 0.5) * RATE))
  pitches.forEach((midi, n) => {
    const f = 440 * 2 ** ((midi - 69) / 12)
    const from = Math.round(n * quarter * RATE)
    const length = Math.round((quarter - 0.06) * RATE)
    for (let i = 0; i < length; i++) {
      const t = i / RATE
      const env = Math.min(1, i / 400, (length - i) / 400)
      samples[from + i] =
        0.3 * env * (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t))
    }
  })
  return { samples, sampleRate: RATE, downbeat: 0 }
}

function fakeTake(audio: HumAudio): HumTake {
  return {
    position: () => ({ beatsLeft: 0, seconds: 1, ended: false }),
    level: () => 0.5,
    stop: () => audio,
    cancel: () => {},
  }
}

beforeEach(() => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: () => Promise.reject(new Error('not here')) },
  })
  vi.stubGlobal('AudioContext', class {})
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  startHumTake.mockReset()
})

function open(controller: MusicController) {
  const host = document.body.appendChild(document.createElement('div'))
  return mount(HumRecord, {
    target: host,
    props: {
      controller,
      t: (key: MusicKey, params?: Record<string, string | number>) => translate(en, key, params),
      lang: 'en',
      countIn: 1,
      at: { x: 0, y: 0 },
      onClose: () => {},
    },
  })
}

const click = (selector: string) =>
  flushSync(() => document.querySelector<HTMLButtonElement>(selector)!.click())
/** the Grid, the shared Select: its list opened and the row picked */
const pickGrid = (value: string) => {
  click('.music-hum-options [role="combobox"]')
  click(`.music-hum-options [role="option"][data-value="${value}"]`)
}

it('Record melody does not ask for the microphone when a part Insert needs cannot load', async () => {
  offline.now = true
  const app = open(new MusicController(newScore()))
  await vi.waitFor(() => expect(document.body.textContent).toContain('offline'))
  offline.now = false
  expect(startHumTake).not.toHaveBeenCalled()
  unmount(app)
})

it('Record melody inserts as one undo step', async () => {
  const doc = newScore()
  doc.global = { ...doc.global, bpm: 120, key: 'C major', timeSig: [4, 4] }
  const controller = new MusicController(doc)
  const before = controller.doc
  startHumTake.mockResolvedValue(fakeTake(sung([67, 69, 71, 72, 74, 72, 71, 69])))
  const app = open(controller)
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>('.music-hum-stop')!.disabled).toBe(false),
  )
  expect(startHumTake).toHaveBeenCalledWith(
    expect.objectContaining({ bpm: 120, timeSig: [4, 4], countIn: 1 }),
  )
  click('.music-hum-stop')
  await vi.waitFor(
    () =>
      expect(document.querySelector<HTMLButtonElement>('.music-hum-insert')?.disabled).toBe(false),
    { timeout: 20_000 },
  )
  expect(document.querySelector('.music-hum-strip rect')).not.toBeNull()
  click('.music-hum-insert')
  const melody = controller.doc.sections[0]!.bars.map((bar) =>
    (bar.notes[controller.track] ?? []).map((e) => e.pitch),
  )
  expect(melody.slice(0, 2)).toEqual([
    [67, 69, 71, 72],
    [74, 72, 71, 69],
  ])
  expect(controller.undo()).toBe(true)
  expect(controller.doc).toBe(before)
  expect(controller.canUndo).toBe(false)
  unmount(app)
})

it('the tab is busy from the start of a take until its melody is in the song or dropped', async () => {
  startHumTake.mockResolvedValue(fakeTake(sung([67, 69, 71, 72])))
  const onBusy = vi.fn()
  const handle = await mountEditor(document.body.appendChild(document.createElement('div')), {
    file: {
      id: 'song',
      name: 'song.gladmusic',
      bytes: serialize(newScore()),
      mimeType: '',
      lastModified: 1,
    },
    lang: 'en',
    platform: { files: {}, dialogs: {} },
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onBusy,
  } as unknown as EditorContext)
  const recording = async () => {
    click('.music-record-melody')
    await vi.waitFor(() => expect(onBusy).toHaveBeenLastCalledWith('Record melody'), 20_000)
  }
  await recording()
  click('.music-hum-stop')
  await vi.waitFor(
    () =>
      expect(document.querySelector<HTMLButtonElement>('.music-hum-insert')?.disabled).toBe(false),
    { timeout: 20_000 },
  )
  expect(onBusy.mock.calls).toEqual([['Record melody']])
  click('.music-hum-insert')
  expect(onBusy).toHaveBeenLastCalledWith(null)
  await recording()
  click('.music-hum [data-close]')
  expect(onBusy).toHaveBeenLastCalledWith(null)
  handle.dispose()
})

it('Record melody never opens the microphone for a score it cannot edit', async () => {
  for (const lock of ['readOnly', 'lockedElsewhere', 'trackGone'] as const) {
    const controller = new MusicController(newScore())
    // the staff's track deleted while the dialog loaded
    if (lock === 'trackGone') controller.track = 'deleted'
    else controller[lock] = true
    let closed = false
    const host = document.body.appendChild(document.createElement('div'))
    const app = mount(HumRecord, {
      target: host,
      props: {
        controller,
        t: (key: MusicKey) => translate(en, key),
        lang: 'en',
        countIn: 1,
        at: { x: 0, y: 0 },
        onClose: () => (closed = true),
      },
    })
    await vi.waitFor(() => expect(closed).toBe(true))
    expect(startHumTake).not.toHaveBeenCalled()
    unmount(app)
  }
})

/** A line of short separated notes: `length` seconds each, one per quarter at `bpm`. */
function short(pitches: number[], bpm: number, length: number): HumAudio {
  const quarter = 60 / bpm
  const samples = new Float32Array(Math.round((pitches.length * quarter + 0.5) * RATE))
  pitches.forEach((midi, n) => {
    const f = 440 * 2 ** ((midi - 69) / 12)
    const from = Math.round(n * quarter * RATE)
    const count = Math.round(length * RATE)
    for (let i = 0; i < count; i++) {
      const env = Math.min(1, i / 200, (count - i) / 200)
      const t = i / RATE
      samples[from + i] =
        0.3 * env * (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t))
    }
  })
  return { samples, sampleRate: RATE, downbeat: 0 }
}

it('Record melody writes where it was pressed, whatever is selected while it loads', async () => {
  const doc = newScore()
  doc.global = { ...doc.global, bpm: 120, key: 'C major', timeSig: [4, 4] }
  const controller = new MusicController(doc)
  // pressed with nothing selected: the first bar of the staff's track
  const pressed = humTargetAt(controller)
  expect(pressed).toMatchObject({ section: doc.sections[0]!.id, bar: 1, track: controller.track })
  // another bar selected after the press, before the dialog has loaded
  flushSync(() => controller.select({ section: pressed.section, bar: 3, note: 0 }))
  startHumTake.mockResolvedValue(fakeTake(sung([67, 69, 71, 72, 74, 72, 71, 69])))
  const host = document.body.appendChild(document.createElement('div'))
  const app = mount(HumRecord, {
    target: host,
    props: {
      controller,
      t: (key: MusicKey, params?: Record<string, string | number>) => translate(en, key, params),
      lang: 'en',
      countIn: 1,
      at: { x: 0, y: 0 },
      target: pressed,
      onClose: () => {},
    },
  })
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>('.music-hum-stop')!.disabled).toBe(false),
  )
  click('.music-hum-stop')
  await vi.waitFor(
    () =>
      expect(document.querySelector<HTMLButtonElement>('.music-hum-insert')?.disabled).toBe(false),
    { timeout: 20_000 },
  )
  click('.music-hum-insert')
  const melody = controller.doc.sections[0]!.bars.map((bar) =>
    (bar.notes[pressed.track] ?? []).map((e) => e.pitch),
  )
  expect(melody.slice(0, 2)).toEqual([
    [67, 69, 71, 72],
    [74, 72, 71, 69],
  ])
  unmount(app)
})

it('Record again chooses the octave with the grid the dialog shows', async () => {
  const doc = newScore()
  doc.global = { ...doc.global, bpm: 60, key: 'C major', timeSig: [4, 4] }
  const controller = new MusicController(doc)
  // A3 notes of 180 ms at 60 BPM: kept by Sixteenths (half a step 125 ms), not by Eighths
  const take = fakeTake(short([57, 57, 57, 57], 60, 0.18))
  startHumTake.mockResolvedValue(take)
  const app = open(controller)
  const preview = async () => {
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLButtonElement>('.music-hum-stop')!.disabled).toBe(false),
    )
    click('.music-hum-stop')
    await vi.waitFor(() => expect(document.querySelector('.music-hum-again')).not.toBeNull(), {
      timeout: 20_000,
    })
  }
  await preview()
  pickGrid('16')
  click('.music-hum-again')
  await preview()
  // the staff's middle (treble B4) is an octave above A3
  expect(document.querySelector('.music-hum-octave output')!.textContent).toBe('+1')
  unmount(app)
})

it('Record melody recomputes the automatic octave with the grid until it is set by hand', async () => {
  const doc = newScore()
  doc.global = { ...doc.global, bpm: 60, key: 'C major', timeSig: [4, 4] }
  const controller = new MusicController(doc)
  startHumTake.mockResolvedValue(fakeTake(short([57, 57, 57, 57], 60, 0.18)))
  const app = open(controller)
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>('.music-hum-stop')!.disabled).toBe(false),
  )
  click('.music-hum-stop')
  await vi.waitFor(
    () => expect(document.querySelector('.music-hum-octave output')).not.toBeNull(),
    {
      timeout: 20_000,
    },
  )
  const shown = () => document.querySelector('.music-hum-octave output')!.textContent
  const grid = pickGrid
  // Eighths drop the 180 ms notes: no octave; Sixteenths keep them: A3 goes up to the staff
  expect(shown()).toBe('0')
  grid('16')
  expect(shown()).toBe('+1')
  // set by hand, the octave stays when the grid changes again
  click('.music-hum-octave button:last-of-type')
  expect(shown()).toBe('+2')
  grid('8')
  expect(shown()).toBe('+2')
  grid('16')
  expect(shown()).toBe('+2')
  // Insert writes with the octave shown: A3 two octaves up (not transposed to the score's key)
  click('.music-hum-to-key')
  click('.music-hum-insert')
  const written = controller.doc.sections[0]!.bars[0]!.notes[controller.track] ?? []
  expect(written.map((e) => e.pitch).filter((p) => p !== null)).toEqual([81, 81, 81, 81])
  unmount(app)
})

it('Record melody never writes to a new track made with the id of the one it was pressed on', async () => {
  const controller = new MusicController(newScore())
  expect(
    'failure' in controller.apply([{ op: 'addTrack', kind: 'notes', id: 'lead', name: 'Lead' }]),
  ).toBe(false)
  flushSync(() => (controller.track = 'lead'))
  // pressed on the lead; while the dialog loads the lead is deleted and a new one made
  const pressed = humTargetAt(controller)
  expect('failure' in controller.apply([{ op: 'deleteTrack', track: 'lead' }])).toBe(false)
  expect(
    'failure' in controller.apply([{ op: 'addTrack', kind: 'notes', id: 'lead', name: 'Lead' }]),
  ).toBe(false)
  let closed = false
  const host = document.body.appendChild(document.createElement('div'))
  const app = mount(HumRecord, {
    target: host,
    props: {
      controller,
      t: (key: MusicKey) => translate(en, key),
      lang: 'en',
      countIn: 1,
      at: { x: 0, y: 0 },
      target: pressed,
      onClose: () => (closed = true),
    },
  })
  await vi.waitFor(() => expect(closed).toBe(true))
  expect(startHumTake).not.toHaveBeenCalled()
  unmount(app)
})

it('Record melody never writes to a track deleted and made anew in one batch', async () => {
  const doc = newScore()
  doc.global = { ...doc.global, bpm: 120, key: 'C major', timeSig: [4, 4] }
  const controller = new MusicController(doc)
  expect(
    'failure' in controller.apply([{ op: 'addTrack', kind: 'notes', id: 'lead', name: 'Lead' }]),
  ).toBe(false)
  flushSync(() => (controller.track = 'lead'))
  const pressed = humTargetAt(controller)
  startHumTake.mockResolvedValue(fakeTake(sung([67, 69, 71, 72])))
  let closed = false
  const host = document.body.appendChild(document.createElement('div'))
  const app = mount(HumRecord, {
    target: host,
    props: {
      controller,
      t: (key: MusicKey) => translate(en, key),
      lang: 'en',
      countIn: 1,
      at: { x: 0, y: 0 },
      target: pressed,
      onClose: () => (closed = true),
    },
  })
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>('.music-hum-stop')!.disabled).toBe(false),
  )
  click('.music-hum-stop')
  await vi.waitFor(
    () =>
      expect(document.querySelector<HTMLButtonElement>('.music-hum-insert')?.disabled).toBe(false),
    { timeout: 20_000 },
  )
  // with the preview open, an agent deletes the lead and adds a new one with its id, in one batch
  expect(
    'failure' in
      controller.apply([
        { op: 'deleteTrack', track: 'lead' },
        { op: 'addTrack', kind: 'notes', id: 'lead', name: 'Lead' },
      ]),
  ).toBe(false)
  expect(controller.trackSerial('lead')).not.toBe(pressed.serial)
  const before = controller.doc
  click('.music-hum-insert')
  expect(closed).toBe(true)
  expect(controller.doc).toBe(before)
  unmount(app)
})

it('Record melody never writes to a track that Undo brings back in place of its own', async () => {
  const doc = newScore()
  doc.global = { ...doc.global, bpm: 120, key: 'C major', timeSig: [4, 4] }
  const controller = new MusicController(doc)
  expect(
    'failure' in controller.apply([{ op: 'addTrack', kind: 'notes', id: 'lead', name: 'Lead' }]),
  ).toBe(false)
  // the lead deleted and made anew in one batch; the take is recorded on the new one
  expect(
    'failure' in
      controller.apply([
        { op: 'deleteTrack', track: 'lead' },
        { op: 'addTrack', kind: 'notes', id: 'lead', name: 'Lead' },
      ]),
  ).toBe(false)
  flushSync(() => (controller.track = 'lead'))
  const pressed = humTargetAt(controller)
  startHumTake.mockResolvedValue(fakeTake(sung([67, 69, 71, 72])))
  let closed = false
  const host = document.body.appendChild(document.createElement('div'))
  const app = mount(HumRecord, {
    target: host,
    props: {
      controller,
      t: (key: MusicKey) => translate(en, key),
      lang: 'en',
      countIn: 1,
      at: { x: 0, y: 0 },
      target: pressed,
      onClose: () => (closed = true),
    },
  })
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>('.music-hum-stop')!.disabled).toBe(false),
  )
  click('.music-hum-stop')
  await vi.waitFor(
    () =>
      expect(document.querySelector<HTMLButtonElement>('.music-hum-insert')?.disabled).toBe(false),
    { timeout: 20_000 },
  )
  // Undo with the preview open brings the original lead back: not the track pressed on
  expect(controller.undo()).toBe(true)
  expect(controller.trackSerial('lead')).not.toBe(pressed.serial)
  const before = controller.doc
  click('.music-hum-insert')
  expect(closed).toBe(true)
  expect(controller.doc).toBe(before)
  // and Redo brings back a track made anew, not the one pressed on either
  expect(controller.redo()).toBe(true)
  expect(controller.trackSerial('lead')).not.toBe(pressed.serial)
  unmount(app)
})

it('Record melody never writes to another track when its track is deleted while it loads', async () => {
  const controller = new MusicController(newScore())
  expect(
    'failure' in controller.apply([{ op: 'addTrack', kind: 'notes', id: 'lead', name: 'Lead' }]),
  ).toBe(false)
  // the staff shows the lead when Record melody is pressed; the lead is deleted before the
  // dialog has loaded, and the controller shows the other notes track
  flushSync(() => (controller.track = 'lead'))
  const pressed = humTargetAt(controller)
  expect('failure' in controller.apply([{ op: 'deleteTrack', track: 'lead' }])).toBe(false)
  expect(controller.track).not.toBe('lead')
  let closed = false
  const host = document.body.appendChild(document.createElement('div'))
  const app = mount(HumRecord, {
    target: host,
    props: {
      controller,
      t: (key: MusicKey) => translate(en, key),
      lang: 'en',
      countIn: 1,
      at: { x: 0, y: 0 },
      target: pressed,
      onClose: () => (closed = true),
    },
  })
  await vi.waitFor(() => expect(closed).toBe(true))
  expect(startHumTake).not.toHaveBeenCalled()
  unmount(app)
})

it('Record melody says when the microphone is refused', async () => {
  const controller = new MusicController(newScore())
  startHumTake.mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'))
  const app = open(controller)
  await vi.waitFor(() =>
    expect(document.querySelector('.music-hum [role="alert"]')?.textContent).toMatch(
      /microphone was refused/,
    ),
  )
  startHumTake.mockRejectedValue(new DOMException('Requested device not found', 'NotFoundError'))
  unmount(app)
  const again = open(controller)
  await vi.waitFor(() =>
    expect(document.querySelector('.music-hum [role="alert"]')?.textContent).toMatch(
      /No microphone was found/,
    ),
  )
  expect(controller.canUndo).toBe(false)
  unmount(again)
  startHumTake.mockRejectedValue(new SoundOutputError())
  const silent = open(controller)
  await vi.waitFor(() =>
    expect(document.querySelector('.music-hum [role="alert"]')?.textContent).toMatch(
      /^\s*The browser could not open a sound output/,
    ),
  )
  unmount(silent)
})

/** Record melody in an editor root, with the shell's controls outside it */
async function openInEditor(cancel: () => void) {
  const editor = document.body.appendChild(document.createElement('div'))
  editor.className = 'gladoffice-music'
  const score = editor.appendChild(document.createElement('div'))
  startHumTake.mockResolvedValue({ ...fakeTake(sung([67, 69])), cancel })
  const state = { closed: 0 }
  const app = mount(HumRecord, {
    target: editor.appendChild(document.createElement('div')),
    props: {
      controller: new MusicController(newScore()),
      t: (key: MusicKey, params?: Record<string, string | number>) => translate(en, key, params),
      lang: 'en',
      countIn: 1,
      at: { x: 0, y: 0 },
      onClose: () => state.closed++,
    },
  })
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>('.music-hum-stop')!.disabled).toBe(false),
  )
  return { app, score, state, dialog: document.querySelector<HTMLElement>('.music-hum')! }
}

it('Record melody leaves a press on its own button to that button', async () => {
  // the button toggles the dialog on its click: a press on it closing the dialog first
  // would let that click open a new take at once
  const cancel = vi.fn()
  const { app, score, state } = await openInEditor(cancel)
  const button = score.appendChild(document.createElement('button'))
  button.className = 'music-record-melody'
  button
    .appendChild(document.createElement('svg'))
    .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  flushSync()
  expect(cancel).not.toHaveBeenCalled()
  expect(state.closed).toBe(0)
  unmount(app)
})

it('Record melody keeps recording when its tab goes behind', async () => {
  // the shell's controls (Home, the tab strip) lie outside the editor: a press there leaves
  // the tab, and leaving a tab never drops the take (docs/spec/shell.md, Background tabs rest)
  const home = document.body.appendChild(document.createElement('button'))
  const cancel = vi.fn()
  const { app, score, state, dialog } = await openInEditor(cancel)
  // a browser light-dismisses an auto popover on any press outside it (jsdom does not)
  expect(dialog.getAttribute('popover')).not.toBe('auto')
  home.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  home.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  flushSync()
  expect(cancel).not.toHaveBeenCalled()
  expect(state.closed).toBe(0)
  expect(dialog.isConnected).toBe(true)
  // a press elsewhere in the editor still closes it and drops the take
  score.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  flushSync()
  expect(cancel).toHaveBeenCalledTimes(1)
  expect(state.closed).toBe(1)
  unmount(app)
})

it('Record melody closes on Escape in the editor', async () => {
  const cancel = vi.fn()
  const { app, state, dialog } = await openInEditor(cancel)
  const stop = dialog.querySelector('.music-hum-stop')!
  // composing text is no close request
  stop.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }),
  )
  expect(state.closed).toBe(0)
  stop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  flushSync()
  expect(cancel).toHaveBeenCalledTimes(1)
  expect(state.closed).toBe(1)
  unmount(app)
})
