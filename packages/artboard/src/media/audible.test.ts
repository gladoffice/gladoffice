// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Whether the editor makes sound, for the shell's tab (docs/spec/shell.md, Tabs › Playing).
import { afterEach, expect, it, vi } from 'vitest'
import { effectSounding, watchSound } from './audible'

/** jsdom does not play: a clip's state is set by hand, then its event is sent */
function clip(root: HTMLElement): HTMLMediaElement {
  const media = root.appendChild(document.createElement('video'))
  let paused = true
  Object.defineProperty(media, 'paused', { get: () => paused })
  const set = (state: boolean, type: string) => {
    paused = state
    media.dispatchEvent(new Event(type))
  }
  return Object.assign(media, {
    play: async () => set(false, 'play'),
    pause: () => set(true, 'pause'),
  })
}

let stop: (() => void) | undefined
afterEach(() => {
  stop?.()
  document.body.replaceChildren()
})

it('an unmuted clip playing and an effect sound make the editor audible', async () => {
  const root = document.body.appendChild(document.createElement('div'))
  const report = vi.fn()
  stop = watchSound(root, report)
  const media = clip(root)

  await media.play()
  expect(report).toHaveBeenLastCalledWith(true)
  media.muted = true
  media.dispatchEvent(new Event('volumechange'))
  expect(report).toHaveBeenLastCalledWith(false)
  media.muted = false
  media.dispatchEvent(new Event('volumechange'))
  expect(report).toHaveBeenLastCalledWith(true)
  media.pause()
  expect(report).toHaveBeenLastCalledWith(false)

  // a clip removed while it plays pauses outside the editor's root, and is still heard
  await media.play()
  media.remove()
  media.pause()
  expect(report).toHaveBeenLastCalledWith(false)

  // effect sounds overlap: the editor is silent once the last one ends
  const first = effectSounding()
  const second = effectSounding()
  expect(report).toHaveBeenLastCalledWith(true)
  first()
  first()
  expect(report).toHaveBeenLastCalledWith(true)
  second()
  expect(report).toHaveBeenLastCalledWith(false)
  // each change is reported once
  expect(report.mock.calls.map(([playing]) => playing)).toEqual([
    true,
    false,
    true,
    false,
    true,
    false,
    true,
    false,
  ])

  // stopped while sounding, the watcher reports silence
  await clip(root).play()
  stop()
  stop = undefined
  expect(report).toHaveBeenLastCalledWith(false)
})
