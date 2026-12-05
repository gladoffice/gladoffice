// SPDX-License-Identifier: Apache-2.0
// The playback report an editor sends the shell's tab (docs/spec/shell.md, Playback control
// on the tab): state changes at once, the moving position at most 4 times a second.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { playbackReporter, type PlaybackSnapshot } from '../src/playback'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('a reporter sends state changes at once and the position at most 4 times a second', () => {
  const report = vi.fn()
  let now: PlaybackSnapshot = { playing: false, paused: false, position: 0, length: 10 }
  let clock = 0
  const reporter = playbackReporter(report, () => now)
  // silent: nothing to say, even when the stopped position moves
  reporter.update()
  now = { ...now, position: 2 }
  reporter.update()
  expect(report).not.toHaveBeenCalled()

  now = { playing: true, paused: false, position: 2, length: 10, seekable: true }
  reporter.update()
  expect(report).toHaveBeenLastCalledWith(true, {
    paused: false,
    position: 2,
    length: 10,
    seekable: true,
  })
  // the position moves on its own: the reporter polls it, 4 times a second
  const tick = () => {
    clock += 0.05
    now = { ...now, position: 2 + clock }
  }
  for (let i = 0; i < 20; i++) {
    tick()
    reporter.update()
    vi.advanceTimersByTime(50)
  }
  // one second: the first report and at most four more
  expect(report.mock.calls.length).toBeGreaterThanOrEqual(4)
  expect(report.mock.calls.length).toBeLessThanOrEqual(5)

  // a pause is sent at once
  report.mockClear()
  now = { ...now, playing: false, paused: true }
  reporter.update()
  expect(report).toHaveBeenCalledTimes(1)
  expect(report.mock.lastCall![0]).toBe(false)
  expect(report.mock.lastCall![1]).toMatchObject({ paused: true })
  // nothing moves while paused: no more reports
  vi.advanceTimersByTime(2000)
  expect(report).toHaveBeenCalledTimes(1)

  // a seek while paused arrives within a quarter second
  now = { ...now, position: 7 }
  reporter.update()
  vi.advanceTimersByTime(250)
  expect(report.mock.lastCall![1]).toMatchObject({ paused: true, position: 7 })

  // stopped: a plain "silent", then nothing on dispose
  now = { playing: false, paused: false, position: 0, length: 10 }
  reporter.update()
  expect(report).toHaveBeenLastCalledWith(false)
  report.mockClear()
  reporter.dispose()
  expect(report).not.toHaveBeenCalled()
})

it('a reporter with nothing to control sends the plain report', () => {
  const report = vi.fn()
  let now: PlaybackSnapshot = { playing: true, controls: false }
  const reporter = playbackReporter(report, () => now)
  reporter.update()
  expect(report).toHaveBeenLastCalledWith(true)
  now = { playing: true, position: 1, length: 4 }
  reporter.update()
  expect(report).toHaveBeenLastCalledWith(true, { paused: false, position: 1, length: 4 })
  reporter.dispose()
})

it('a reporter disposed while it sounds tells the tab it stopped', () => {
  const report = vi.fn()
  const reporter = playbackReporter(report, () => ({ playing: true, position: 1 }))
  reporter.update()
  expect(report).toHaveBeenLastCalledWith(true, { paused: false, position: 1 })
  reporter.dispose()
  expect(report).toHaveBeenLastCalledWith(false)
  vi.advanceTimersByTime(1000)
  expect(report).toHaveBeenCalledTimes(2)
})
