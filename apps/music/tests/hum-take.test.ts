// SPDX-License-Identifier: Apache-2.0
// A Record melody take's capture (docs/spec/music/hum.md, Record melody) with a fake audio
// graph: the limit holds in the capture itself, and a failed setup releases the microphone.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mic = vi.hoisted(() => ({
  open: vi.fn(async () => ({ id: 'stream' }) as unknown as MediaStream),
  release: vi.fn(),
}))
vi.mock('@gladoffice/platform/microphone', () => ({
  openMicrophone: mic.open,
  releaseMicrophone: mic.release,
}))
import { MAX_TAKE_SECONDS, startHumTake } from '../src/hum/record'

const RATE = 8000
const BLOCK = 4096
/** The audio graph a take builds, with a clock the test moves and a microphone it feeds. */
class FakeContext {
  static failClicks = false
  static latency = 0
  static last: FakeContext
  sampleRate = RATE
  currentTime = 0
  outputLatency = FakeContext.latency
  baseLatency = 0
  destination = {}
  closed = false
  processor: { onaudioprocess: ((e: unknown) => void) | null } & Record<string, unknown> = {
    onaudioprocess: null,
    connect: () => {},
    disconnect: () => {},
  }
  constructor() {
    FakeContext.last = this
  }
  resume = async () => {}
  close = async () => {
    this.closed = true
  }
  createMediaStreamSource = () => ({ connect: () => {}, disconnect: () => {} })
  createScriptProcessor = () => this.processor
  createBuffer = (_c: number, length: number) => {
    if (FakeContext.failClicks) throw new RangeError('bad length')
    const data = new Float32Array(length)
    return { getChannelData: () => data }
  }
  createBufferSource = () => ({ connect: () => {}, start: () => {}, stop: () => {} })
  /** one captured block, the clock moving with it */
  feed() {
    this.currentTime += BLOCK / RATE
    const block = new Float32Array(BLOCK).fill(0.1)
    this.processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => block } })
  }
}

beforeEach(() => {
  FakeContext.failClicks = false
  FakeContext.latency = 0
  vi.stubGlobal('AudioContext', FakeContext)
})
afterEach(() => {
  vi.unstubAllGlobals()
  mic.open.mockClear()
  mic.release.mockClear()
})

it('Record melody ends a take at its limit in the capture, with no frames drawn', async () => {
  const take = await startHumTake({ bpm: 120, timeSig: [4, 4], countIn: 1 })
  const context = FakeContext.last
  // the count-in counts its four clicks, not the lead before the first
  expect(take.position().beatsLeft).toBe(4)
  // the limit and a minute more of microphone callbacks, no animation frame in between
  const blocks = Math.ceil(((MAX_TAKE_SECONDS + 62.2) * RATE) / BLOCK)
  for (let i = 0; i < blocks; i++) context.feed()
  expect(mic.release).toHaveBeenCalledTimes(1)
  expect(context.closed).toBe(true)
  expect(take.position()).toMatchObject({ seconds: MAX_TAKE_SECONDS, ended: true })
  const audio = take.stop()
  // one beat of the count-in, then the take up to its limit, not a sample more
  expect(audio.downbeat).toBeCloseTo(0.5, 3)
  expect(audio.samples.length / RATE).toBeCloseTo(0.5 + MAX_TAKE_SECONDS, 3)
})

it('Record melody counts its limit from the downbeat the singer hears', async () => {
  // the clicks are heard a quarter of a second late: the singer still gets the whole limit
  FakeContext.latency = 0.25
  const take = await startHumTake({ bpm: 120, timeSig: [4, 4], countIn: 1 })
  const context = FakeContext.last
  const blocks = Math.ceil(((MAX_TAKE_SECONDS + 4) * RATE) / BLOCK)
  for (let i = 0; i < blocks; i++) context.feed()
  expect(take.position().ended).toBe(true)
  const audio = take.stop()
  expect(audio.downbeat).toBeCloseTo(0.5, 3)
  expect(audio.samples.length / RATE - audio.downbeat).toBeCloseTo(MAX_TAKE_SECONDS, 3)
})

it('Record melody shows the take starting at the downbeat the singer hears', async () => {
  FakeContext.latency = 0.3
  const take = await startHumTake({ bpm: 120, timeSig: [4, 4], countIn: 1 })
  const context = FakeContext.last
  // the downbeat is played 2.2 s in (0.2 s lead, one bar of 2 s) and heard at 2.5 s
  context.currentTime = 2.3
  expect(take.position()).toMatchObject({ beatsLeft: 1, seconds: 0 })
  context.currentTime = 2.51
  expect(take.position().beatsLeft).toBe(0)
  expect(take.position().seconds).toBeCloseTo(0.01, 6)
})

it('Record melody takes the output latency in force at the downbeat', async () => {
  // a wired output (20 ms) at the start, a Bluetooth one (220 ms) from 1 s into the count-in
  FakeContext.latency = 0.02
  const take = await startHumTake({ bpm: 120, timeSig: [4, 4], countIn: 1 })
  const context = FakeContext.last
  context.feed()
  context.feed()
  context.outputLatency = 0.22
  // the downbeat is played at 2.2 s and heard at 2.42 s: the cue waits for it
  context.currentTime = 2.3
  expect(take.position().beatsLeft).toBe(1)
  context.currentTime = 2.43
  expect(take.position().beatsLeft).toBe(0)
  context.currentTime = 2 * (BLOCK / RATE)
  const fed = 12
  for (let i = 0; i < fed - 2; i++) context.feed()
  const audio = take.stop()
  // the take keeps one beat (0.5 s) before the downbeat heard at 2.42 s
  expect(audio.downbeat).toBeCloseTo(0.5, 3)
  expect(audio.samples.length / RATE).toBeCloseTo((fed * BLOCK) / RATE - (2.42 - 0.5), 3)
})

it('Record melody freezes the output latency at the played downbeat for every reader', async () => {
  FakeContext.latency = 0.02
  const take = await startHumTake({ bpm: 120, timeSig: [4, 4], countIn: 1 })
  const context = FakeContext.last
  // just after the downbeat is played (2.2 s), before any microphone callback: the cue
  // reads the latency (20 ms) and shows the take as started at 2.22 s
  context.currentTime = 2.25
  expect(take.position().beatsLeft).toBe(0)
  // the output then switches to Bluetooth (220 ms): the take keeps the origin it showed
  context.outputLatency = 0.22
  context.currentTime = 0
  const fed = 12
  for (let i = 0; i < fed; i++) context.feed()
  const audio = take.stop()
  expect(audio.downbeat).toBeCloseTo(0.5, 3)
  expect(audio.samples.length / RATE).toBeCloseTo((fed * BLOCK) / RATE - (2.22 - 0.5), 3)
})

it('Record melody keeps one beat of a long count-in, not a second', async () => {
  // two bars of 12/4 at 20 BPM: 72 s of count-in, a beat of 3 s
  const take = await startHumTake({ bpm: 20, timeSig: [12, 4], countIn: 2 })
  const context = FakeContext.last
  const blocks = Math.ceil(((72.2 + 110) * RATE) / BLOCK)
  for (let i = 0; i < blocks; i++) context.feed()
  expect(take.position().ended).toBe(false)
  const audio = take.stop()
  expect(audio.downbeat).toBeCloseTo(3, 3)
  expect(audio.samples.length / RATE).toBeLessThan(3 + 111)
})

it('Record melody says when the browser opens no sound output, and releases the microphone', async () => {
  vi.useFakeTimers()
  try {
    vi.stubGlobal(
      'AudioContext',
      class extends FakeContext {
        override resume = () => new Promise<void>(() => {})
      },
    )
    const refused = expect(startHumTake({ bpm: 120, timeSig: [4, 4], countIn: 1 })).rejects.toThrow(
      'no sound output',
    )
    await vi.advanceTimersByTimeAsync(5000)
    await refused
    expect(mic.release).toHaveBeenCalledTimes(1)
    expect(FakeContext.last.closed).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it('Record melody releases the microphone when the take cannot be set up', async () => {
  FakeContext.failClicks = true
  await expect(startHumTake({ bpm: 120, timeSig: [4, 4], countIn: 1 })).rejects.toThrow()
  expect(mic.release).toHaveBeenCalledTimes(1)
  expect(FakeContext.last.closed).toBe(true)
  // a tempo the metronome cannot click never opens the microphone
  mic.open.mockClear()
  await expect(startHumTake({ bpm: 0, timeSig: [4, 4], countIn: 1 })).rejects.toThrow(RangeError)
  // nor a meter the take could not be written in
  await expect(startHumTake({ bpm: 120, timeSig: [4, 3], countIn: 1 })).rejects.toThrow(RangeError)
  expect(mic.open).not.toHaveBeenCalled()
})
