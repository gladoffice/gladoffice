// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/design-animation.md, Animated presentations: the show
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Player } from '../../animation/player'
import { buildTimeline, type Step } from '../../animation/timeline'
import { createMedia } from '../../media/media'
import type { Page } from '../../types'
import { createPage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import { SlideClock, playMoment, stepsFrom, type ClockMoment } from './slide-clock'

const timeline = { length: 3000, segments: [{ start: 0 }, { start: 1000 }, { start: 2000 }] }
let seen: { at: number; run: boolean }[]
let stops: number
let clock: SlideClock

beforeEach(() => {
  vi.useFakeTimers()
  seen = []
  stops = 0
  clock = new SlideClock(
    timeline,
    ({ at, run }) => seen.push({ at, run }),
    () => stops++,
  )
})
afterEach(() => {
  clock.close()
  vi.useRealTimers()
})

it('it plays to the next pause point and waits', () => {
  clock.start()
  vi.advanceTimersByTime(999)
  expect(seen).toEqual([{ at: 0, run: true }])
  vi.advanceTimersByTime(60_000)
  expect(seen).toEqual([
    { at: 0, run: true },
    { at: 1000, run: false },
  ])
  expect(clock.forward()).toBe(true)
  expect(seen.at(-1)).toEqual({ at: 1000, run: true })
  expect(clock.segment).toBe(1)
})

it('forward while it plays jumps to the pause point', () => {
  clock.start()
  vi.advanceTimersByTime(300)
  clock.forward()
  expect(seen.at(-1)).toEqual({ at: 1000, run: false })
  vi.advanceTimersByTime(60_000)
  expect(seen).toHaveLength(2)
})

it('a talk hears each stop and each start once, whatever is gone back to', () => {
  const click = vi.fn()
  ui.talk = { click } as never
  clock.start()
  expect(click).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1000)
  expect(click).toHaveBeenCalledTimes(1)
  clock.forward()
  clock.forward()
  expect(click).toHaveBeenCalledTimes(3)
  clock.back()
  clock.forward()
  vi.advanceTimersByTime(1000)
  expect(click).toHaveBeenCalledTimes(3)
  clock.forward()
  expect(click).toHaveBeenCalledTimes(4)
  clock.finish()
  clock.back()
  clock.forward()
  expect(click).toHaveBeenCalledTimes(4)
  ui.talk = null
})

it('back shows the pause point before', () => {
  clock.start()
  expect(clock.back()).toBe(false)
  clock.forward()
  expect(clock.back()).toBe(false)
  clock.forward()
  vi.advanceTimersByTime(300)
  expect(clock.back()).toBe(true)
  expect(seen.at(-1)).toEqual({ at: 1000, run: false })
  clock.finish()
  expect(clock.back()).toBe(true)
  expect(seen.at(-1)).toEqual({ at: 2000, run: false })
})

it('at the end the slide goes on moving, and forward leaves it', () => {
  clock.start()
  clock.forward()
  clock.forward()
  clock.forward()
  clock.forward()
  vi.advanceTimersByTime(1000)
  expect(seen.at(-1)).toEqual({ at: 2000, run: true })
  expect(stops).toBe(3)
  expect(clock.forward()).toBe(false)
  clock.finish()
  expect(seen.at(-1)).toEqual({ at: 3000, run: true })
})

it('background music plays on over a pause point, and a clip stops when its time ends', () => {
  vi.stubGlobal('CSS', { escape: (s: string) => s })
  const node = () => {
    const media = {
      paused: true,
      currentTime: 0,
      playbackRate: 1,
      duration: 60,
      play: async () => void (media.paused = false),
      pause: () => void (media.paused = true),
    }
    return media
  }
  const [song, clip] = [node(), node()]
  const root = {
    querySelector: (q: string) => (q.includes('clip') ? { querySelector: () => clip } : song),
  } as unknown as HTMLElement
  const media = createMedia({ kind: 'video', src: '', mimeType: 'video/mp4' })
  const play = { effect: 'play', duration: 0, delay: 0, trigger: 'auto', order: 0 }
  const page = {
    ...createPage(),
    timeline,
    elements: [
      { ...media, id: 'song', kind: 'audio', music: { name: 'Song' }, animation: play },
      { ...media, id: 'clip', time: { end: 500 }, animation: play },
    ],
  } as Page
  const player = { seek() {}, resume() {} } as unknown as Player
  const built = buildTimeline(page)
  const at = (m: Omit<ClockMoment, 'since'>) =>
    playMoment(root, player, page, built, { ...m, since: performance.now() })
  const stop = at({ at: 0, until: 1000, run: true })
  vi.advanceTimersByTime(300)
  expect([song.paused, clip.paused]).toEqual([false, false])
  vi.advanceTimersByTime(300)
  expect([song.paused, clip.paused]).toEqual([false, true])
  stop()
  at({ at: 1000, until: 1000, run: false })
  expect(song.paused).toBe(false)
  vi.unstubAllGlobals()
})

it('a segment sounds only the steps that start in it', () => {
  const step = (id: string, delay: number) => ({ id, delay, duration: 0, effect: 'fade' }) as Step
  const steps = [step('a', 0), step('b', 1000), step('c', 300), step('d', 700)]
  const moment: ClockMoment = { at: 1000, until: 2000, run: true, since: 0 }
  expect(stepsFrom(steps, moment).map((s) => [s.id, s.delay])).toEqual([
    ['b', 0],
    ['c', 300],
  ])
  expect(stepsFrom(steps, { ...moment, run: false })).toEqual([])
})
