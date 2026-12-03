// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Whether the editor makes sound, for the shell's tab (docs/spec/shell.md, Tabs › Playing),
// and the tab's control of its clips (shell.md, Playback control on the tab).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import {
  effectSounding,
  setSoundTransport,
  soundChanged,
  watchSound,
  type SoundWatch,
} from './audible'

/** jsdom does not play: a clip's state is set by hand, then its event is sent */
function clip(
  root: HTMLElement,
  duration = NaN,
): HTMLMediaElement & { set(paused: boolean, type: string): void } {
  const media = root.appendChild(document.createElement('video'))
  let paused = true
  let time = 0
  Object.defineProperty(media, 'paused', { get: () => paused })
  Object.defineProperty(media, 'duration', { get: () => duration })
  Object.defineProperty(media, 'currentTime', {
    get: () => time,
    set: (value: number) => void (time = value),
  })
  const set = (state: boolean, type: string) => {
    paused = state
    media.dispatchEvent(new Event(type))
  }
  return Object.assign(media, {
    set,
    play: async () => set(false, 'play'),
    pause: () => set(true, 'pause'),
  })
}

let watch: SoundWatch | undefined
afterEach(() => {
  watch?.stop()
  watch = undefined
  document.body.replaceChildren()
})

/** whether each report said the editor sounds */
const sounding = (report: ReturnType<typeof vi.fn>) =>
  report.mock.calls.map(([playing]) => playing as boolean)

it('an unmuted clip playing and an effect sound make the editor audible', async () => {
  const root = document.body.appendChild(document.createElement('div'))
  const report = vi.fn()
  watch = watchSound(root, report)
  const media = clip(root)

  await media.play()
  expect(report.mock.lastCall?.[0]).toBe(true)
  media.muted = true
  media.dispatchEvent(new Event('volumechange'))
  expect(report).toHaveBeenLastCalledWith(false)
  media.muted = false
  media.dispatchEvent(new Event('volumechange'))
  expect(report.mock.lastCall?.[0]).toBe(true)
  media.pause()
  expect(report).toHaveBeenLastCalledWith(false)

  // a clip removed while it plays pauses outside the editor's root, and is still heard
  await media.play()
  media.remove()
  media.pause()
  expect(report).toHaveBeenLastCalledWith(false)

  // effect sounds overlap: the editor is silent once the last one ends; nothing to control
  const first = effectSounding()
  const second = effectSounding()
  expect(report).toHaveBeenLastCalledWith(true)
  first()
  first()
  expect(report).toHaveBeenLastCalledWith(true)
  second()
  expect(report).toHaveBeenLastCalledWith(false)
  // each change is reported once
  expect(sounding(report)).toEqual([true, false, true, false, true, false, true, false])

  // stopped while sounding, the watcher reports silence
  await clip(root).play()
  watch.stop()
  watch = undefined
  expect(report).toHaveBeenLastCalledWith(false)
})

it("the tab's commands pause, resume and seek the heard clips", async () => {
  const root = document.body.appendChild(document.createElement('div'))
  const report = vi.fn()
  watch = watchSound(root, report)
  const media = clip(root, 30)
  await media.play()
  media.currentTime = 4
  expect(report).toHaveBeenLastCalledWith(true, {
    paused: false,
    position: 0,
    length: 30,
    seekable: true,
  })

  watch.playback({ action: 'pause' })
  expect(media.paused).toBe(true)
  expect(report).toHaveBeenLastCalledWith(false, {
    paused: true,
    position: 4,
    length: 30,
    seekable: true,
  })
  watch.playback({ action: 'seek', position: 12 })
  expect(media.currentTime).toBe(12)
  watch.playback({ action: 'play' })
  await Promise.resolve()
  expect(media.paused).toBe(false)
  expect(report.mock.lastCall?.[0]).toBe(true)
  expect(report.mock.lastCall?.[1]).toMatchObject({ paused: false })

  watch.playback({ action: 'stop' })
  expect(media.paused).toBe(true)
  expect(media.currentTime).toBe(0)
  expect(report).toHaveBeenLastCalledWith(false)
})

it('the tab stays paused until a clip plays on, a refused play can be retried, a removed clip never plays', async () => {
  const root = document.body.appendChild(document.createElement('div'))
  const report = vi.fn()
  watch = watchSound(root, report)
  const media = clip(root, 30)
  await media.play()
  watch.playback({ action: 'pause' })
  const calls = report.mock.calls.length
  // the browser starts it later: until then the tab stays paused (its focus stays)
  let start: () => void = () => {}
  const play = vi.spyOn(media, 'play').mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        start = () => {
          media.set(false, 'play')
          resolve()
        }
      }),
  )
  watch.playback({ action: 'play' })
  expect(report.mock.calls.length).toBe(calls)
  start()
  await Promise.resolve()
  expect(report.mock.lastCall?.[0]).toBe(true)

  // refused: still paused, and Play tries again
  watch.playback({ action: 'pause' })
  play.mockImplementation(async () => Promise.reject(new Error('NotAllowedError')))
  watch.playback({ action: 'play' })
  await new Promise((resolve) => setTimeout(resolve))
  expect(report.mock.lastCall?.[1]).toMatchObject({ paused: true })
  watch.playback({ action: 'play' })
  expect(play).toHaveBeenCalledTimes(3)

  // its slide went away: Play does not start it, and the tab hears silence
  media.remove()
  watch.playback({ action: 'play' })
  expect(play).toHaveBeenCalledTimes(3)
  expect(report).toHaveBeenLastCalledWith(false)
})

it('seek and stop follow the audible clip, not a muted one', async () => {
  const root = document.body.appendChild(document.createElement('div'))
  const report = vi.fn()
  watch = watchSound(root, report)
  const heard = clip(root, 30)
  await heard.play()
  const muted = clip(root, 10)
  muted.muted = true
  await muted.play()
  muted.currentTime = 2
  expect(report.mock.lastCall?.[1]).toMatchObject({ length: 30 })
  watch.playback({ action: 'seek', position: 12 })
  expect(heard.currentTime).toBe(12)
  expect(muted.currentTime).toBe(2)
  watch.playback({ action: 'stop' })
  expect(heard.currentTime).toBe(0)
  expect(heard.paused).toBe(true)
  expect(muted.currentTime).toBe(2)
})

it('a clip unmuted while another plays becomes the one the tab follows', async () => {
  const root = document.body.appendChild(document.createElement('div'))
  const report = vi.fn()
  watch = watchSound(root, report)
  const first = clip(root, 30)
  await first.play()
  const second = clip(root, 10)
  second.muted = true
  await second.play()
  second.muted = false
  second.dispatchEvent(new Event('volumechange'))
  expect(report.mock.lastCall?.[1]).toMatchObject({ length: 10 })
  watch.playback({ action: 'seek', position: 4 })
  expect(second.currentTime).toBe(4)
  expect(first.currentTime).toBe(0)
  // the first one turned up becomes the one the tab follows
  first.volume = 0.2
  first.dispatchEvent(new Event('volumechange'))
  first.volume = 1
  first.dispatchEvent(new Event('volumechange'))
  expect(report.mock.lastCall?.[1]).toMatchObject({ length: 30 })
  watch.playback({ action: 'seek', position: 6 })
  expect(first.currentTime).toBe(6)
})

it('a transport (the video timeline) takes the commands, not the clips under it', async () => {
  const root = document.body.appendChild(document.createElement('div'))
  const report = vi.fn()
  const state = { playing: true, paused: false, position: 3, length: 20 }
  const control = vi.fn()
  setSoundTransport({ state: () => state, control })
  try {
    watch = watchSound(root, report)
    const media = clip(root, 30)
    await media.play()
    expect(report).toHaveBeenLastCalledWith(true, {
      paused: false,
      position: 3,
      length: 20,
      seekable: true,
    })
    watch.playback({ action: 'pause' })
    expect(control).toHaveBeenLastCalledWith({ action: 'pause' })
    expect(media.paused).toBe(false)
    // its own changes come through soundChanged
    Object.assign(state, { playing: false, paused: true })
    soundChanged()
    expect(report).toHaveBeenLastCalledWith(false, expect.objectContaining({ paused: true }))
  } finally {
    setSoundTransport(null)
  }
})

it("the video timeline is the tab's transport: pause, seek, play and stop", async () => {
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const { timeline } = await import('../components/video/state.svelte')
  const root = document.body.appendChild(document.createElement('div'))
  const report = vi.fn()
  watch = watchSound(root, report)
  timeline.length = 20_000
  // a video with nothing to hear (text only) shows no speaker while it plays
  timeline.audible = false
  timeline.play()
  flushSync()
  expect(report).not.toHaveBeenCalled()
  timeline.pause()
  flushSync()
  expect(report).not.toHaveBeenCalled()
  timeline.audible = true
  timeline.play()
  flushSync()
  expect(report).toHaveBeenLastCalledWith(true, expect.objectContaining({ length: 20 }))
  watch.playback({ action: 'pause' })
  flushSync()
  expect(timeline.playing).toBe(false)
  expect(report).toHaveBeenLastCalledWith(false, expect.objectContaining({ paused: true }))
  watch.playback({ action: 'seek', position: 5 })
  expect(timeline.playhead).toBe(5000)
  watch.playback({ action: 'play' })
  flushSync()
  expect(timeline.playing).toBe(true)
  watch.playback({ action: 'seek', position: 8 })
  // a seek while it plays goes on playing from there
  expect(timeline.playing).toBe(true)
  expect(timeline.playhead).toBeGreaterThanOrEqual(8000)
  // a seek to the end stops there: over, not paused, never started again from 0
  watch.playback({ action: 'seek', position: 20 })
  flushSync()
  expect(timeline.playing).toBe(false)
  expect(timeline.playhead).toBe(20_000)
  expect(report).toHaveBeenLastCalledWith(false)
  timeline.seek(8000)
  timeline.play()
  flushSync()
  watch.playback({ action: 'stop' })
  flushSync()
  expect(timeline.playing).toBe(false)
  expect(timeline.previewing).toBe(false)
  expect(timeline.playhead).toBe(0)
  expect(report).toHaveBeenLastCalledWith(false)
})
