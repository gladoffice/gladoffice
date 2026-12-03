// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Whether the editor makes sound, for the shell's tab (docs/spec/shell.md, Tabs › Playing),
// and the tab's control of its clips (shell.md, Playback control on the tab).
import { afterEach, expect, it, vi } from 'vitest'
import { effectSounding, watchSound, type SoundWatch } from './audible'

/** jsdom does not play: a clip's state is set by hand, then its event is sent */
function clip(root: HTMLElement, duration = NaN): HTMLMediaElement {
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
