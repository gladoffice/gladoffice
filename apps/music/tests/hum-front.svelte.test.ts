// SPDX-License-Identifier: Apache-2.0
// Record melody behind another tab (docs/spec/shell.md, Background tabs rest): the take goes
// on, its meter and clock stop, and they read the take again when the tab is back.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { newScore } from '@gladoffice/music-core'
import HumRecord from '../src/hum/HumRecord.svelte'
import { MusicController } from '../src/controller.svelte'
import { en, translate, type MusicKey } from '../src/strings'
import type { HumTake } from '../src/hum/record'

const { startHumTake } = vi.hoisted(() => ({ startHumTake: vi.fn<() => Promise<HumTake>>() }))
vi.mock('../src/hum/record', () => ({ MAX_TAKE_SECONDS: 120, startHumTake }))

let frames: Map<number, FrameRequestCallback>
beforeEach(() => {
  frames = new Map()
  let next = 1
  vi.stubGlobal('AudioContext', class {})
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: () => Promise.reject(new Error('not here')) },
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(next, callback)
    return next++
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
})
afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  startHumTake.mockReset()
})

const runFrames = () => {
  const due = [...frames]
  frames.clear()
  for (const [, callback] of due) callback(0)
}

it("Record melody's meter rests behind its tab and reads the take again in front", async () => {
  const level = vi.fn(() => 0.5)
  const cancel = vi.fn()
  startHumTake.mockResolvedValue({
    position: () => ({ beatsLeft: 0, seconds: 1, ended: false }),
    level,
    stop: () => ({ samples: new Float32Array(16), sampleRate: 16_000, downbeat: 0 }),
    cancel,
  })
  const props = $state({
    controller: new MusicController(newScore()),
    t: (key: MusicKey, params?: Record<string, string | number>) => translate(en, key, params),
    lang: 'en',
    countIn: 1,
    at: { x: 0, y: 0 },
    front: true,
    onClose: () => {},
  })
  const app = mount(HumRecord, { target: document.body, props })
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>('.music-hum-stop')!.disabled).toBe(false),
  )
  runFrames()
  expect(frames.size).toBe(1)

  props.front = false
  flushSync()
  const read = level.mock.calls.length
  runFrames()
  expect(frames.size).toBe(0)
  expect(level).toHaveBeenCalledTimes(read)
  expect(cancel).not.toHaveBeenCalled()

  props.front = true
  flushSync()
  expect(level.mock.calls.length).toBeGreaterThan(read)
  expect(frames.size).toBe(1)
  unmount(app)
})

it('a take that reaches its limit behind its tab is handed over there', async () => {
  let ended = false
  const stop = vi.fn(() => ({ samples: new Float32Array(16), sampleRate: 16_000, downbeat: 0 }))
  startHumTake.mockResolvedValue({
    position: () => ({ beatsLeft: 0, seconds: 1, ended }),
    level: () => 0.5,
    stop,
    cancel: () => {},
  })
  const props = $state({
    controller: new MusicController(newScore()),
    t: (key: MusicKey, params?: Record<string, string | number>) => translate(en, key, params),
    lang: 'en',
    countIn: 1,
    at: { x: 0, y: 0 },
    front: false,
    onClose: () => {},
  })
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const app = mount(HumRecord, { target: document.body, props })
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLButtonElement>('.music-hum-stop')!.disabled).toBe(false),
  )
  try {
    flushSync()
    expect(frames.size).toBe(0)
    ended = true
    vi.advanceTimersByTime(1000)
    expect(stop).toHaveBeenCalledTimes(1)
    // its samples go on to transcription: the dialog leaves the take for its result
    flushSync()
    expect(document.querySelector('.music-hum-stop')).toBeNull()
  } finally {
    vi.useRealTimers()
    unmount(app)
  }
})

// docs/spec/accessibility.md, Keyboard › A press never loses the focus
it('Record melody takes the keyboard focus, keeps it when Stop goes away and gives it back', async () => {
  startHumTake.mockResolvedValue({
    position: () => ({ beatsLeft: 0, seconds: 1, ended: false }),
    level: () => 0.5,
    stop: () => ({ samples: new Float32Array(16), sampleRate: 16_000, downbeat: 0 }),
    cancel: () => {},
  })
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const app = mount(HumRecord, {
    target: document.body,
    props: {
      controller: new MusicController(newScore()),
      t: (key: MusicKey, params?: Record<string, string | number>) => translate(en, key, params),
      lang: 'en',
      countIn: 1,
      at: { x: 0, y: 0 },
      front: true,
      onClose: () => {},
    },
  })
  flushSync()
  const popover = document.querySelector<HTMLElement>('.music-hum')!
  expect(document.activeElement).toBe(popover)
  const stop = () => document.querySelector<HTMLButtonElement>('.music-hum-stop')!
  await vi.waitFor(() => expect(stop().disabled).toBe(false))
  stop().focus()
  stop().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  stop().click()
  flushSync()
  await new Promise((resolve) => setTimeout(resolve))
  expect(document.querySelector('.music-hum-stop')).toBeNull()
  // not Close: a second Enter would drop the take
  expect(document.activeElement).toBe(popover)
  unmount(app)
  expect(document.activeElement).toBe(opener)
})
