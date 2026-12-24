// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The `+` on a video's Sound effects and Voice lanes (docs/spec/video.md, 3. Audio rows): an
// uploaded file and a recorded take become a clip of their length at the playhead.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import { createDocument } from '../../../utils/factory'
import AddClipMenu from './AddClipMenu.svelte'
import { ui } from '../../uiState.svelte'

vi.mock('../../../sound/player', () => ({ previewSound: vi.fn() }))
const mic = vi.hoisted(() => ({
  stop: vi.fn(),
  released: vi.fn(),
  blob: null as Blob | null,
  size: 0,
  /** the recorder stops by itself: its microphone is gone */
  lost: () => {},
}))
vi.mock('./record', () => ({
  canRecordVoice: () => true,
  openMicrophone: async () => ({ getTracks: () => [] }),
  deniedMicrophone: () => false,
  releaseMicrophone: mic.released,
  recordVoice: () => {
    let finish: (b: Blob | null) => void = () => {}
    const done = new Promise<Blob | null>((resolve) => (finish = resolve))
    mic.lost = () => finish(mic.blob)
    return {
      level: () => 0.5,
      size: () => mic.size,
      stop: () => {
        mic.stop()
        finish(mic.blob)
      },
      done,
    }
  },
}))

/** every decoded file lasts 2.5 s */
beforeEach(() => {
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      async decodeAudioData() {
        return { duration: 2.5 }
      }
    },
  )
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'video' })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const wav = (name: string) =>
  new File([new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0])], name, { type: 'audio/wav' })

it.each(['sfx', 'voice'] as const)(
  'Upload audio on the %s lane adds the file as a clip of its length at the playhead',
  async (lane) => {
    const add = vi.fn()
    const onclose = vi.fn()
    const menu = render(AddClipMenu, { lane, at: 1200, add, onclose })
    flushSync()
    const input = menu.container.querySelector<HTMLInputElement>('[data-add-clip-file]')!
    Object.defineProperty(input, 'files', { value: [wav('Door knock.wav')], configurable: true })
    await fireEvent.change(input)
    await vi.waitFor(() => expect(add).toHaveBeenCalled())
    expect(add.mock.calls[0]![0]).toMatchObject({
      track: lane,
      name: 'Door knock',
      start: 1200,
      duration: 2500,
    })
    expect(String(add.mock.calls[0]![0].src)).toMatch(/^data:audio\/wav;base64,/)
    expect(onclose).toHaveBeenCalled()
    menu.unmount()
  },
)

it('a file that is not audio is refused on the lane', async () => {
  const add = vi.fn()
  const onclose = vi.fn()
  const menu = render(AddClipMenu, { lane: 'sfx', at: 0, add, onclose })
  flushSync()
  const input = menu.container.querySelector<HTMLInputElement>('[data-add-clip-file]')!
  const text = new File(['hello'], 'notes.txt', { type: 'text/plain' })
  Object.defineProperty(input, 'files', { value: [text], configurable: true })
  await fireEvent.change(input)
  await vi.waitFor(() =>
    expect(menu.getByRole('alert').textContent).toBe('This file is not audio that can be played.'),
  )
  expect(add).not.toHaveBeenCalled()
  expect(onclose).not.toHaveBeenCalled()
  expect(input.value).toBe('')
  menu.unmount()
})

it('Record counts in 3-2-1, records, and Stop puts a Voice recording of its length on the lane', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  mic.blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' })
  const add = vi.fn()
  const onRecordStart = vi.fn()
  const onRecordStop = vi.fn()
  const menu = render(AddClipMenu, {
    lane: 'voice',
    at: 3000,
    add,
    onclose: vi.fn(),
    onRecordStart,
    onRecordStop,
  })
  flushSync()
  await fireEvent.click(menu.container.querySelector('[data-voice-record]')!)
  await vi.waitFor(() => expect(menu.container.querySelector('[data-voice-count]')).not.toBeNull())
  expect(menu.container.querySelector('[data-voice-count]')!.textContent).toBe('3')
  vi.advanceTimersByTime(3000)
  flushSync()
  // the video plays muted from the clip's start while the take records
  expect(onRecordStart).toHaveBeenCalledWith(3000)
  await fireEvent.click(menu.container.querySelector('[data-voice-stop]')!)
  await vi.waitFor(() => expect(add).toHaveBeenCalled())
  expect(mic.stop).toHaveBeenCalled()
  expect(onRecordStop).toHaveBeenCalled()
  expect(add.mock.calls[0]![0]).toMatchObject({
    track: 'voice',
    name: 'Voice recording',
    start: 3000,
    duration: 2500,
  })
  expect(String(add.mock.calls[0]![0].src)).toMatch(/^data:audio\/webm;base64,/)
  menu.unmount()
})

/** the Voice menu at 3000 ms, recording past its count-in */
async function recording(
  extra: {
    onRefused?: (take: Blob, name: string) => Promise<boolean>
    onBusy?: (message: string) => () => void
  } = {},
) {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  mic.stop.mockClear()
  mic.blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' })
  const props = { add: vi.fn(), onclose: vi.fn(), onRecordStart: vi.fn(), onRecordStop: vi.fn() }
  const menu = render(AddClipMenu, { lane: 'voice', at: 3000, ...props, ...extra })
  flushSync()
  await fireEvent.click(menu.container.querySelector('[data-voice-record]')!)
  await vi.waitFor(() => expect(menu.container.querySelector('[data-voice-count]')).not.toBeNull())
  vi.advanceTimersByTime(3000)
  flushSync()
  expect(props.onRecordStart).toHaveBeenCalledWith(3000)
  return { menu, ...props }
}

it('Esc while recording stops the take and adds it at the playhead', async () => {
  const { menu, add, onRecordStop } = await recording()
  await fireEvent.keyDown(window, { key: 'Escape' })
  await vi.waitFor(() => expect(add).toHaveBeenCalled())
  expect(mic.stop).toHaveBeenCalled()
  expect(onRecordStop).toHaveBeenCalled()
  expect(add.mock.calls[0]![0]).toMatchObject({
    track: 'voice',
    name: 'Voice recording',
    start: 3000,
  })
  menu.unmount()
})

it('the tab is busy while a take records, until it is added or dropped', async () => {
  const ended = vi.fn()
  const onBusy = vi.fn(() => ended)
  const kept = await recording({ onBusy })
  expect(onBusy.mock.calls).toEqual([['Recording']])
  kept.add.mockImplementation(() => expect(ended).not.toHaveBeenCalled())
  await fireEvent.click(kept.menu.container.querySelector('[data-voice-stop]')!)
  await vi.waitFor(() => expect(kept.add).toHaveBeenCalledOnce())
  kept.menu.unmount()
  expect(ended).toHaveBeenCalledOnce()
  const dropped = await recording({ onBusy })
  expect(onBusy).toHaveBeenCalledTimes(2)
  dropped.menu.unmount()
  expect(ended).toHaveBeenCalledTimes(2)
})

it('a recording over 50 MB says so while it records and is offered as a file', async () => {
  const ended = vi.fn()
  const onRefused = vi.fn(async (_take: Blob, _name: string) => {
    expect(ended).not.toHaveBeenCalled()
    return true
  })
  const { menu, add, onclose } = await recording({ onRefused, onBusy: () => ended })
  mic.size = 50 * 1024 * 1024 + 1
  mic.blob = new Blob([new Uint8Array(mic.size)], { type: 'audio/webm' })
  try {
    await vi.waitFor(() =>
      expect(menu.getByRole('alert').textContent).toBe('An audio clip can be at most 50 MB.'),
    )
    await fireEvent.click(menu.container.querySelector('[data-voice-stop]')!)
    await vi.waitFor(() => expect(onRefused).toHaveBeenCalledOnce())
    expect(onRefused).toHaveBeenCalledWith(mic.blob, 'Voice recording.webm')
    await vi.waitFor(() => expect(ended).toHaveBeenCalledOnce())
    expect(add).not.toHaveBeenCalled()
    expect(onclose).not.toHaveBeenCalled()
    expect(menu.getByRole('alert').textContent).toBe('An audio clip can be at most 50 MB.')
  } finally {
    mic.size = 0
    menu.unmount()
  }
})

it('a microphone that disappears ends the recording and adds the take', async () => {
  const { menu, add, onRecordStop } = await recording()
  mic.lost()
  await vi.waitFor(() => expect(add).toHaveBeenCalledOnce())
  expect(onRecordStop).toHaveBeenCalledOnce()
  menu.unmount()
})

it('a click outside while recording keeps the popover open and the take recording', async () => {
  const { menu, add, onclose } = await recording()
  const outside = document.createElement('div')
  document.body.append(outside)
  await fireEvent.pointerDown(outside)
  await fireEvent.mouseDown(outside)
  flushSync()
  expect(onclose).not.toHaveBeenCalled()
  expect(mic.stop).not.toHaveBeenCalled()
  expect(menu.container.querySelector('[data-voice-stop]')).not.toBeNull()
  await fireEvent.click(menu.container.querySelector('[data-voice-stop]')!)
  await vi.waitFor(() => expect(add).toHaveBeenCalled())
  menu.unmount()
})

it('the voice meter rests behind its tab, the take records on and is kept on return', async () => {
  // docs/spec/shell.md, Background tabs rest
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const frames = new Map<number, FrameRequestCallback>()
  let next = 1
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(next, callback)
    return next++
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  mic.blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' })
  mic.stop.mockClear()
  const add = vi.fn()
  const menu = render(AddClipMenu, { lane: 'voice', at: 0, add, onclose: vi.fn() })
  flushSync()
  try {
    await fireEvent.click(menu.container.querySelector('[data-voice-record]')!)
    await vi.waitFor(() =>
      expect(menu.container.querySelector('[data-voice-count]')).not.toBeNull(),
    )
    vi.advanceTimersByTime(3000)
    flushSync()
    expect(frames.size).toBe(1)

    ui.front = false
    flushSync()
    expect(frames.size).toBe(0)
    expect(mic.stop).not.toHaveBeenCalled()

    ui.front = true
    flushSync()
    expect(frames.size).toBe(1)
    await fireEvent.click(menu.container.querySelector('[data-voice-stop]')!)
    await vi.waitFor(() => expect(add).toHaveBeenCalled())
  } finally {
    ui.front = true
    menu.unmount()
  }
})

it('Stop during the count-in records nothing and lets the microphone go', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const add = vi.fn()
  const menu = render(AddClipMenu, { lane: 'voice', at: 0, add, onclose: vi.fn() })
  flushSync()
  await fireEvent.click(menu.container.querySelector('[data-voice-record]')!)
  await vi.waitFor(() => expect(menu.container.querySelector('[data-voice-stop]')).not.toBeNull())
  await fireEvent.click(menu.container.querySelector('[data-voice-stop]')!)
  vi.advanceTimersByTime(5000)
  flushSync()
  expect(mic.released).toHaveBeenCalled()
  expect(add).not.toHaveBeenCalled()
  expect(menu.container.querySelector('[data-voice-record]')).not.toBeNull()
  menu.unmount()
})
