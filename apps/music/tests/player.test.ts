// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MusicRenderer,
  newScore,
  paramSpecs,
  parseMusicFile,
  serializeText,
  type MusicDoc,
} from '@gladoffice/music-core'
import { SoundOutputError } from '@gladoffice/platform/sound-output'
import { Player } from '../src/player.svelte'
import { playFailed } from '../src/strings'
import type { RenderRequest, WorkerRequest } from '../src/render-worker'

class RenderWorker extends EventTarget {
  static latest: RenderWorker
  requests: RenderRequest[] = []
  constructor() {
    super()
    RenderWorker.latest = this
  }
  postMessage(request: WorkerRequest) {
    // preloads and seeks are covered in player-progressive.test.ts
    if (!request.type || request.type === 'render') this.requests.push(request)
  }
  reply(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
  settle() {
    const { id, doc } = this.requests.at(-1)!
    const result = new MusicRenderer(8000).update(doc)
    this.reply({ id, ...result, ...result.stats })
  }
  terminate() {}
}

const starts = vi.fn()
let resume: () => Promise<void>
class TestAudioContext {
  state = 'suspended'
  currentTime = 0
  sampleRate = 44_100
  getOutputTimestamp() {
    return { contextTime: 1, performanceTime: performance.now() }
  }
  destination = {}
  resume() {
    return resume()
  }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    return { duration: length / sampleRate, copyToChannel() {} }
  }
  createBufferSource() {
    return { connect() {}, disconnect() {}, start: starts, stop() {} }
  }
  close() {}
}

function score(): MusicDoc {
  const doc = newScore()
  doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
  doc.sections[0]!.bars = [{ notes: { melody: [{ pitch: 60, dur: { base: 4 } }] } }]
  return doc
}

const players: Player[] = []
function player() {
  const result = new Player()
  players.push(result)
  return result
}
const outcome = <T>(promise: Promise<T>) =>
  promise.then(
    () => 'resolved',
    (e: Error) => e.message,
  )

beforeEach(() => {
  vi.useFakeTimers()
  starts.mockClear()
  resume = async () => {}
  vi.stubGlobal('Worker', RenderWorker)
  vi.stubGlobal('AudioContext', TestAudioContext)
})
afterEach(() => {
  for (const item of players.splice(0)) item.dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('music player sound measurements', () => {
  const figures = { lufs: -16 }
  async function ready() {
    const subject = player()
    subject.render(score(), 0)
    await vi.runOnlyPendingTimersAsync()
    const worker = RenderWorker.latest
    worker.settle()
    const post = vi.spyOn(worker, 'postMessage')
    /** the `count`th measurement is asked of the Worker, for render `id` */
    const asked = (count: number, id: number) =>
      vi.waitFor(() => {
        const requests = post.mock.calls.map(([request]) => request)
        expect(requests.filter((r) => r.type === 'measure')).toHaveLength(count)
        expect(requests.at(-1)).toMatchObject({ type: 'measure', id })
      })
    return { subject, worker, post, asked }
  }

  it('measures a finished render in its Worker, and an unchanged score only once', async () => {
    const { subject, worker, post, asked } = await ready()
    const first = subject.measure()
    await asked(1, 1)
    worker.reply({ id: 1, kind: 'sound', sound: figures })
    expect(await first).toEqual(figures)
    expect(await subject.measure()).toEqual(figures)
    expect(post).toHaveBeenCalledTimes(1)
    // the render played on is still the score's
    expect((await subject.current()).left.length).toBeGreaterThan(0)
    // an edit is measured again, after its own render
    subject.render(score(), 0)
    const second = subject.measure()
    await vi.runOnlyPendingTimersAsync()
    worker.settle()
    await asked(2, 2)
    worker.reply({ id: 2, kind: 'sound', sound: { lufs: -20 } })
    expect(await second).toEqual({ lufs: -20 })
  })

  it('measures the song at its own tempo while slow practice is on', async () => {
    const { subject, worker } = await ready()
    await subject.setSpeed(0.5)
    const sound = subject.measure()
    await vi.runOnlyPendingTimersAsync()
    const own = RenderWorker.latest
    expect(own).not.toBe(worker)
    expect(own.requests.at(-1)!.doc.global.bpm).toBe(score().global.bpm)
    const post = vi.spyOn(own, 'postMessage')
    own.settle()
    await vi.waitFor(() =>
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: 'measure', id: 1 })),
    )
    own.reply({ id: 1, kind: 'sound', sound: figures })
    expect(await sound).toEqual(figures)
  })

  it('Stop ends the wait and keeps the figures for the next call; a failed one starts again', async () => {
    const { subject, worker, post, asked } = await ready()
    const stop = new AbortController()
    const stopped = outcome(subject.measure(stop.signal))
    await asked(1, 1)
    stop.abort(new Error('stopped'))
    expect(await stopped).toBe('stopped')
    worker.reply({ id: 1, kind: 'sound', sound: figures })
    expect(await subject.measure()).toEqual(figures)
    expect(post).toHaveBeenCalledTimes(1)

    subject.render(score(), 0)
    const failed = outcome(subject.measure())
    await vi.runOnlyPendingTimersAsync()
    worker.settle()
    await asked(2, 2)
    worker.reply({ id: 2, kind: 'sound', sound: 'The score changed.' })
    expect(await failed).toBe('The score changed.')
    await vi.runAllTimersAsync()
    const closed = outcome(subject.measure())
    await asked(3, 2)
    subject.dispose()
    expect(await closed).toBe('The music player is closed.')
  })
})

it('the heard position counts back through the count-in on the clock of events', async () => {
  const subject = player()
  subject.setMetronome({ on: false, countIn: 1 })
  expect(subject.positionAt(performance.now())).toBeNull()
  subject.render(score(), 0)
  const playing = subject.play()
  await vi.runOnlyPendingTimersAsync()
  RenderWorker.latest.settle()
  await playing
  const now = performance.now()
  // the output is 1 s into the context's clock now: one bar of count-in is not over yet
  const position = subject.positionAt(now)!
  expect(position).toBeLessThan(0)
  expect(subject.positionAt(now + 250)).toBeCloseTo(position + 0.25)
  expect(subject.positionAt(now + 1000 * (1 - position))).toBeCloseTo(1)
})

describe('music player render failures', () => {
  it('worker render errors reject pending samples and playback without leaving rendering busy', async () => {
    const subject = player()
    subject.render(score(), 0)
    const samples = outcome(subject.current())
    const playback = outcome(subject.play())
    await vi.runOnlyPendingTimersAsync()
    RenderWorker.latest.reply({ id: 1, error: 'Invalid array length' })
    expect(subject.rendering).toBe(false)
    expect(await samples).toContain('Invalid array length')
    expect(await playback).toContain('Invalid array length')
    expect(subject.playing).toBe(false)
    expect(starts).not.toHaveBeenCalled()
    await expect(subject.current()).rejects.toThrow('Invalid array length')
  })

  it.each(['error', 'messageerror'])(
    'worker error and messageerror events reject pending consumers and allow a later render (%s)',
    async (type) => {
      const subject = player()
      subject.render(score(), 0)
      const samples = outcome(subject.current())
      await vi.runOnlyPendingTimersAsync()
      RenderWorker.latest.dispatchEvent(
        type === 'error'
          ? new ErrorEvent(type, { message: 'Worker failed to load' })
          : new MessageEvent(type),
      )
      expect(subject.rendering).toBe(false)
      expect(await samples).not.toBe('resolved')
      subject.render(score(), 0)
      const recovered = subject.current()
      await vi.runOnlyPendingTimersAsync()
      if (RenderWorker.latest.requests.length === 2) RenderWorker.latest.settle()
      expect((await recovered).left.length).toBeGreaterThan(0)
      expect(subject.rendering).toBe(false)
    },
  )

  it('a setting that is not a number blocks synthesis and recovers after correction', async () => {
    const subject = player()
    for (const broken of [
      { ...score(), global: { ...score().global, bpm: Number.NaN } },
      { ...score(), master: { ...score().master, gainDb: Number.NaN } },
    ]) {
      subject.render(broken, 0)
      const samples = outcome(subject.current())
      await vi.runOnlyPendingTimersAsync()
      expect(subject.rendering).toBe(false)
      expect(RenderWorker.latest.requests).toHaveLength(0)
      expect(await samples).not.toBe('resolved')
    }
    subject.render(score(), 0)
    const recovered = subject.current()
    await vi.runOnlyPendingTimersAsync()
    RenderWorker.latest.settle()
    expect((await recovered).left.every(Number.isFinite)).toBe(true)
  })
})

describe('music player clamped settings', () => {
  it('the player plays a score whose settings are out of range', async () => {
    const doc = score()
    const [name, spec] = Object.entries(paramSpecs(doc.tracks[0]!.instrument.preset))[0]!
    doc.tracks[0]!.instrument.params[name] = spec.max + 1
    doc.global.bpm = 5000
    doc.master.reverb.decay = -1
    doc.tracks[0]!.mix.pan = 2
    doc.master.gainDb = 100
    // the real renderer plays it as the clamped score
    const audio = new MusicRenderer(8000).update(parseMusicFile(serializeText(doc)))
    expect(audio.left.length).toBeGreaterThan(0)
    expect(audio.left.every(Number.isFinite)).toBe(true)
    const subject = player()
    subject.render(doc, 0)
    const samples = subject.current()
    await vi.runOnlyPendingTimersAsync()
    expect(RenderWorker.latest.requests).toHaveLength(1)
    RenderWorker.latest.settle()
    expect((await samples).left.length).toBeGreaterThan(0)
  })
})

describe('music player cancellation', () => {
  it('Play waits, not sounds, while the audio context resumes', async () => {
    // the shell's tab shows no speaker before sound starts (docs/spec/shell.md, Playing)
    let resumed: () => void = () => {}
    resume = () => new Promise<void>((done) => (resumed = done))
    const subject = player()
    subject.render(score(), 0)
    const playback = subject.play()
    expect(subject.playing).toBe(true)
    expect(subject.waiting).toBe(true)
    resumed()
    subject.stop()
    await playback
    expect(subject.waiting).toBe(false)
  })

  it('music player says when the browser opens no sound output, and plays once it does', async () => {
    // Firefox without an output device: resume() neither resolves nor rejects
    resume = () => new Promise<void>(() => {})
    const subject = player()
    subject.render(score(), 0)
    await vi.runOnlyPendingTimersAsync()
    RenderWorker.latest.settle()
    const playback = outcome(subject.play())
    await vi.advanceTimersByTimeAsync(5000)
    expect(await playback).toContain('no sound output')
    expect(subject.playing).toBe(false)
    expect(subject.waiting).toBe(false)
    resume = async () => {}
    await subject.play()
    expect(starts).toHaveBeenCalled()
  })

  it("a failed Play's late words are dropped once another Play was pressed", async () => {
    const subject = player()
    const say = vi.fn()
    const failed = playFailed(new SoundOutputError(), 'en', subject, say)
    void subject.play()
    await failed
    expect(say).not.toHaveBeenCalled()
    await playFailed(new SoundOutputError(), 'en', subject, say)
    expect(say.mock.lastCall![0].text).toContain('Connect speakers')
  })

  it('a paused Play says nothing of a sound output that never opened', async () => {
    resume = () => new Promise<void>(() => {})
    const subject = player()
    subject.render(score(), 0)
    const playback = outcome(subject.play())
    subject.pause()
    await vi.advanceTimersByTimeAsync(5000)
    expect(await playback).toBe('resolved')
  })

  it('stop cancels Play waiting for its first render', async () => {
    const subject = player()
    subject.render(score(), 0)
    const playback = subject.play()
    await vi.runOnlyPendingTimersAsync()
    subject.stop()
    RenderWorker.latest.settle()
    await playback
    expect(starts).not.toHaveBeenCalled()
    expect(subject.playing).toBe(false)
  })

  it.each(['pause', 'stop', 'dispose'] as const)(
    'music player cancels Play waiting for audio activation (%s)',
    async (action) => {
      const subject = player()
      subject.render(score(), 0)
      await vi.runOnlyPendingTimersAsync()
      RenderWorker.latest.settle()
      let activate!: () => void
      resume = () => new Promise<void>((resolve) => (activate = resolve))
      const playback = subject.play()
      subject[action]()
      activate()
      await playback
      expect(starts).not.toHaveBeenCalled()
      expect(subject.playing).toBe(false)
    },
  )

  it('disposal rejects pending render consumers', async () => {
    const subject = player()
    subject.render(score(), 0)
    const result = outcome(subject.current())
    subject.dispose()
    expect(await result).toContain('closed')
  })
})

describe('music metronome in the transport', () => {
  it('music metronome counts in before the score and clicks each beat while playing', async () => {
    const subject = player()
    const doc = score()
    doc.global.bpm = 120
    subject.setMetronome({ on: true, countIn: 1 })
    subject.render(doc, 0)
    await vi.runOnlyPendingTimersAsync()
    RenderWorker.latest.settle()
    await subject.play()
    const times = starts.mock.calls.map((call) => call[0] as number)
    // four count-in clicks half a second apart, then the score and its beat-1 click two seconds later
    const first = times[0]!
    expect(times.slice(0, 4).map((t) => +(t - first).toFixed(3))).toEqual([0, 0.5, 1, 1.5])
    expect(times.slice(4).map((t) => +(t - first).toFixed(3))).toContain(2)
    expect(subject.position()).toBe(0)
  })

  it('music metronome schedules clicks inside a loop as it wraps', async () => {
    const { clicksIn } = await import('../src/metronome')
    const clicks = [0, 0.5, 1, 1.5].map((seconds, k) => ({
      seconds,
      beat: k,
      accent: k === 0,
      countIn: false,
    }))
    expect(clicksIn(clicks, 0.25, 0, 2, { start: 0.5, end: 1.5 })).toEqual([
      { at: 0.25, accent: false },
      { at: 0.75, accent: false },
      { at: 1.25, accent: false },
      { at: 1.75, accent: false },
    ])
    expect(clicksIn(clicks, 0, 0.6, 1.2, null)).toEqual([{ at: 1, accent: false }])
  })
})
