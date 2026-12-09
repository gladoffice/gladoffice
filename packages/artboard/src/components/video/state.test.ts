// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The timeline's view state (docs/spec/video.md, 3).
import { expect, it, vi } from 'vitest'
import { rulerLabel, timeline, timelineRoom, VIDEO_CANVAS_MIN } from './state.svelte'
import { ui } from '../uiState.svelte'

it('a playing video behind its tab moves the playhead ten times a second, not every frame', () => {
  // its scene clips and effect sounds follow the playhead, so it goes on, only slower
  // (docs/spec/shell.md, Background tabs rest)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  const frames = new Map<number, FrameRequestCallback>()
  let next = 1
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(next, callback)
    return next++
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  const runFrames = () => {
    const due = [...frames.values()]
    frames.clear()
    for (const callback of due) callback(0)
  }
  try {
    timeline.length = 1000
    timeline.rewind()
    timeline.play()
    vi.advanceTimersByTime(16)
    runFrames()
    expect(timeline.playhead).toBe(16)

    ui.front = false
    vi.advanceTimersByTime(16)
    runFrames()
    expect(frames.size).toBe(0)
    vi.advanceTimersByTime(99)
    expect(timeline.playhead).toBe(32)
    vi.advanceTimersByTime(1)
    expect(timeline.playhead).toBe(132)
    expect(frames.size).toBe(0)

    // in front again, on the next frame
    ui.front = true
    vi.advanceTimersByTime(100)
    expect(frames.size).toBe(1)
    runFrames()
    expect(timeline.playhead).toBe(232)

    // behind, it still stops at the video's end
    ui.front = false
    runFrames()
    vi.advanceTimersByTime(1000)
    expect(timeline.playhead).toBe(1000)
    expect(timeline.playing).toBe(false)
  } finally {
    ui.front = true
    timeline.rewind()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

it('the timeline zooms out to half a pixel a second', () => {
  timeline.setZoom(0.1)
  expect(timeline.zoom).toBe(0.5)
  timeline.setZoom(80)
})

it('ruler labels read m:ss from a minute on', () => {
  // tenths under a second's steps, seconds under a minute, then minutes and seconds
  expect(rulerLabel(1500, 500)).toBe('1.5s')
  expect(rulerLabel(45_000, 5000)).toBe('45s')
  expect(rulerLabel(60_000, 5000)).toBe('1:00')
  expect(rulerLabel(1_730_000, 10_000)).toBe('28:50')
  expect(rulerLabel(1_810_000, 10_000)).toBe('30:10')
  expect(rulerLabel(90_000, 30_000)).toBe('1:30')
})

it('the timeline leaves the canvas at least 240 px', () => {
  expect(VIDEO_CANVAS_MIN).toBe(240)
  // a canvas of 400 px under which the panel is 304: the panel may grow to 464
  expect(timelineRoom(400, 304)).toBe(464)
  // not measured yet: no limit
  expect(timelineRoom(0, 304)).toBe(Infinity)
})

it('the snapping choice is kept in this browser', async () => {
  localStorage.removeItem('gladoffice.video.timelineSnap')
  expect(timeline.snap).toBe(true)
  timeline.toggleSnap()
  expect(timeline.snap).toBe(false)
  expect(localStorage.getItem('gladoffice.video.timelineSnap')).toBe('0')
  timeline.toggleSnap()
  expect(localStorage.getItem('gladoffice.video.timelineSnap')).toBe('1')
  // a new visit reads it back
  localStorage.setItem('gladoffice.video.timelineSnap', '0')
  vi.resetModules()
  const fresh = await import('./state.svelte')
  expect(fresh.timeline.snap).toBe(false)
  // blocked storage: on by default, and a toggle still works for the visit
  const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  vi.resetModules()
  const blocked = (await import('./state.svelte')).timeline
  expect(blocked.snap).toBe(true)
  blocked.toggleSnap()
  expect(blocked.snap).toBe(false)
  get.mockRestore()
  set.mockRestore()
  localStorage.removeItem('gladoffice.video.timelineSnap')
})
