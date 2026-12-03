// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { newScore } from '@gladoffice/music-core'
import HumRecord from '../src/hum/HumRecord.svelte'
import { MusicController } from '../src/controller.svelte'
import { en, translate, type MusicKey } from '../src/strings'
import type { HumAudio, HumTake } from '../src/hum/record'

const { startHumTake } = vi.hoisted(() => ({ startHumTake: vi.fn<() => Promise<HumTake>>() }))
vi.mock('../src/hum/record', () => ({ MAX_TAKE_SECONDS: 120, startHumTake }))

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
  const pressed = { section: doc.sections[0]!.id, bar: 1, track: controller.track }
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
  const select = document.querySelector<HTMLSelectElement>('.music-hum-options select')!
  select.value = '16'
  flushSync(() => select.dispatchEvent(new Event('change')))
  click('.music-hum-again')
  await preview()
  // the staff's middle (treble B4) is an octave above A3
  expect(document.querySelector('.music-hum-octave output')!.textContent).toBe('+1')
  unmount(app)
})

it('Record melody never writes to another track when its track is deleted while it loads', async () => {
  const controller = new MusicController(newScore())
  expect(
    'failure' in controller.apply([{ op: 'addTrack', kind: 'notes', id: 'lead', name: 'Lead' }]),
  ).toBe(false)
  // the staff shows the lead when Record melody is pressed; the lead is deleted before the
  // dialog has loaded, and the controller shows the other notes track
  const pressed = 'lead'
  expect('failure' in controller.apply([{ op: 'deleteTrack', track: pressed }])).toBe(false)
  expect(controller.track).not.toBe(pressed)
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
      target: { section: controller.doc.sections[0]!.id, bar: 1, track: pressed },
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
})
