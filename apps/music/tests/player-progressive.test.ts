// SPDX-License-Identifier: Apache-2.0
// Progressive playback and seeking (docs/spec/music.md, Progressive playback, Seeking):
// the player against a scripted Worker and a recording AudioContext.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyMusicOps, newScore, type MusicDoc } from '@gladoffice/music-core'
import { Player } from '../src/player.svelte'
import type { RenderReply, RenderRequest, WorkerRequest } from '../src/render-worker'

const SR = 8_000

class ScriptedWorker extends EventTarget {
  static latest: ScriptedWorker
  messages: WorkerRequest[] = []
  constructor() {
    super()
    ScriptedWorker.latest = this
  }
  postMessage(message: WorkerRequest) {
    this.messages.push(message)
  }
  reply(data: RenderReply) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
  get renders() {
    return this.messages.filter((m): m is RenderRequest => !m.type || m.type === 'render')
  }
  terminate() {}
}

interface Started {
  when: number
  offset: number
  length: number
  loop: boolean
  node: {
    buffer: { samples: Float32Array } | null
    onended: (() => void) | null
    stopped: number | undefined
    disconnected: boolean
    loopStart: number
    loopEnd: number
  }
}
let started: Started[] = []
class RecordingContext {
  state = 'running'
  currentTime = 0
  sampleRate = SR
  destination = {}
  resume() {
    return Promise.resolve()
  }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    const samples = new Float32Array(length)
    return {
      length,
      duration: length / sampleRate,
      samples,
      copyToChannel: (part: Float32Array) => samples.set(part),
    }
  }
  createBufferSource() {
    const node = {
      buffer: null as { length: number; samples: Float32Array } | null,
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      onended: null as (() => void) | null,
      stopped: undefined as number | undefined,
      disconnected: false,
      connect() {},
      disconnect() {
        node.disconnected = true
      },
      start(when = 0, offset = 0) {
        started.push({ when, offset, length: node.buffer!.length, loop: node.loop, node })
      },
      stop(when = 0) {
        node.stopped = when
      },
    }
    return node
  }
  close() {}
}

function score(): MusicDoc {
  const doc = newScore()
  doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
  return doc
}

const players: Player[] = []
let context: RecordingContext
function player() {
  const result = new Player()
  players.push(result)
  return result
}
const seconds = (n: number) => new Float32Array(Math.round(n * SR)).fill(0.1)
const sounding = () =>
  started.filter(
    ({ when, offset, length, loop, node }) =>
      !node.disconnected &&
      when <= context.currentTime &&
      (node.stopped === undefined || node.stopped > context.currentTime) &&
      (loop || when + length / SR - offset > context.currentTime),
  )

/** Render ahead of the audio clock, leaving five current or scheduled sources. */
function renderAhead(id: number) {
  for (const [from, length] of [
    [1, 2],
    [3, 4],
    [7, 8],
    [15, 15],
  ] as const)
    ScriptedWorker.latest.reply(chunk(id, from, length))
  ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
}

/** Render request 1 of `length` seconds, progressively. */
async function begin(subject: Player, length: number) {
  subject.render(score(), 0)
  await vi.runOnlyPendingTimersAsync()
  const id = ScriptedWorker.latest.renders.at(-1)!.id
  ScriptedWorker.latest.reply(beginning(id, length))
  return id
}
const beginning = (id: number, length: number): RenderReply => ({
  id,
  kind: 'begin',
  length: length * SR,
  sampleRate: SR,
  long: length > 600,
})
const chunk = (id: number, from: number, length: number, exact = true): RenderReply => ({
  id,
  kind: 'chunk',
  from: from * SR,
  left: seconds(length),
  right: seconds(length),
  exact,
})

beforeEach(() => {
  vi.useFakeTimers()
  started = []
  vi.stubGlobal('Worker', ScriptedWorker)
  vi.stubGlobal(
    'AudioContext',
    class extends RecordingContext {
      constructor() {
        super()
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        context = this
      }
    },
  )
})
afterEach(() => {
  for (const item of players.splice(0)) item.dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('practice speed', () => {
  it('goes on from the same beat, its times those of the written song', async () => {
    const subject = player()
    const id = await begin(subject, 30)
    ScriptedWorker.latest.reply(chunk(id, 0, 30))
    ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
    await subject.play()
    context.currentTime += 6
    const before = subject.position()
    await subject.setSpeed(0.5)
    await vi.runOnlyPendingTimersAsync()
    const { doc, id: slow, from } = ScriptedWorker.latest.renders.at(-1)!
    expect(doc.global.bpm).toBe(score().global.bpm / 2)
    expect(from).toBeCloseTo(2 * before)
    // the full tempo sounds until the slow render can take over
    expect(subject.position()).toBeCloseTo(before)
    expect(subject.pace).toBe(1)
    ScriptedWorker.latest.reply(beginning(slow, 60))
    ScriptedWorker.latest.reply(chunk(slow, 0, 60))
    ScriptedWorker.latest.reply({ id: slow, kind: 'done', ms: 5, rendered: 5 })
    expect(subject.duration).toBe(30)
    const joined = started.at(-1)!
    const lead = joined.when - context.currentTime
    expect(60 - joined.length / SR).toBeCloseTo(2 * (before + lead))
    expect(subject.pace).toBe(0.5)
    context.currentTime = joined.when + 4
    expect(subject.position()).toBeCloseTo(before + lead + 2)
    subject.setLoop({ start: 10, end: 12 })
    expect(started.at(-1)!.node).toMatchObject({ loopStart: 20, loopEnd: 24 })
    subject.stop()
  })

  it('a render that arrives during the count-in keeps its clicks and its first beat', async () => {
    const subject = player()
    subject.setMetronome({ on: false, countIn: 1 })
    const reply = async () => {
      const id = await begin(subject, 60)
      ScriptedWorker.latest.reply(chunk(id, 0, 60))
      ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
    }
    await reply()
    await subject.play()
    const first = started.at(-1)!
    context.currentTime += 0.5
    await reply()
    expect(started.at(-1)).not.toBe(first)
    expect(started.at(-1)).toMatchObject({ when: first.when, offset: 0 })
    expect(started.slice(0, 4).every((s) => !s.node.disconnected)).toBe(true)
  })

  it('a change during the count-in counts in again at the new speed', async () => {
    const subject = player()
    subject.setMetronome({ on: false, countIn: 1 })
    const reply = async (id: number, seconds: number) => {
      ScriptedWorker.latest.reply(beginning(id, seconds))
      ScriptedWorker.latest.reply(chunk(id, 0, seconds))
      ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
    }
    await reply(await begin(subject, 30), 30)
    await subject.play()
    const bar = started.at(-1)!.when - context.currentTime
    context.currentTime += 0.5
    await subject.setSpeed(0.5)
    await vi.runOnlyPendingTimersAsync()
    await reply(ScriptedWorker.latest.renders.at(-1)!.id, 60)
    expect(started.at(-1)!.when - context.currentTime).toBeCloseTo(2 * bar, 1)
  })

  it('an export under way keeps the written tempo, and a take is not moved', async () => {
    const subject = player()
    const id = await begin(subject, 30)
    const file = subject.current()
    const slower = subject.setSpeed(0.5)
    await vi.runOnlyPendingTimersAsync()
    expect(ScriptedWorker.latest.renders.at(-1)!.id).toBe(id)
    ScriptedWorker.latest.reply(chunk(id, 0, 30))
    ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
    expect((await file).left.length).toBe(30 * SR)
    await slower
    expect(subject.speed).toBe(0.5)
    subject.recording = true
    subject.seek(5)
    expect(subject.position()).toBe(0)
  })

  it('the count-in and the metronome follow it, a recording is left out', async () => {
    const subject = player()
    const follow = vi.fn()
    subject.follower = { start: follow, stop() {} }
    await subject.setSpeed(0.5)
    subject.setMetronome({ on: false, countIn: 1 })
    const id = await begin(subject, 60)
    ScriptedWorker.latest.reply(chunk(id, 0, 60))
    ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
    await subject.play()
    const clicks = started.slice(0, -1).map((s) => s.when)
    const beat = (2 * 60) / score().global.bpm
    expect(clicks).toHaveLength(4)
    expect(clicks[1]! - clicks[0]!).toBeCloseTo(beat)
    expect(started.at(-1)!.when - clicks[3]!).toBeCloseTo(beat)
    expect(follow).not.toHaveBeenCalled()
  })
})

describe('music player progressive playback', () => {
  it('music player preloads data files on open and on a preset change', async () => {
    const subject = player()
    const doc = score()
    subject.render(doc)
    // at once, before the render's debounce
    const preloads = () => ScriptedWorker.latest.messages.filter((m) => m.type === 'preload')
    expect(preloads()).toHaveLength(1)
    expect(ScriptedWorker.latest.renders).toHaveLength(0)
    expect(preloads()[0]).toMatchObject({
      tracks: doc.tracks.map((t) => ({ instrument: { preset: t.instrument.preset } })),
    })
    // an edit that keeps the instruments asks for nothing new
    subject.render(doc)
    expect(preloads()).toHaveLength(1)
    const changed = {
      ...doc,
      tracks: doc.tracks.map((t, i) =>
        i ? t : { ...t, instrument: { ...t.instrument, preset: 'violin' } },
      ),
    } as MusicDoc
    subject.render(changed)
    expect(preloads()).toHaveLength(2)
    expect(preloads()[1]).toMatchObject({ tracks: [{ instrument: { preset: 'violin' } }] })
  })

  it('music player plays the first chunk and schedules later chunks back to back', async () => {
    const subject = player()
    const id = await begin(subject, 6)
    const playback = subject.play()
    await vi.advanceTimersByTimeAsync(0)
    expect(subject.waiting).toBe(true)
    ScriptedWorker.latest.reply(chunk(id, 0, 1))
    await playback
    expect(subject.waiting).toBe(false)
    expect(started).toHaveLength(1)
    expect(started[0]).toMatchObject({ offset: 0, length: SR })
    ScriptedWorker.latest.reply(chunk(id, 1, 2))
    expect(started).toHaveLength(2)
    // the second node starts where the first one ends, to the sample
    expect(started[1]!.when).toBeCloseTo(started[0]!.when + 1, 9)
    expect(started[1]!.length).toBe(2 * SR)
    ScriptedWorker.latest.reply(chunk(id, 3, 3))
    expect(started[2]!.when).toBeCloseTo(started[0]!.when + 3, 9)
    ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 3 })
    expect(subject.rendering).toBe(false)
    expect((await subject.current()).left.length).toBe(6 * SR)
  })

  it('music player shows preparing until audio arrives and then plays by itself', async () => {
    const subject = player()
    const id = await begin(subject, 6)
    let done = false
    void subject.play().then(() => (done = true))
    await vi.advanceTimersByTimeAsync(0)
    expect(subject.playing).toBe(true)
    expect(subject.waiting).toBe(true)
    expect(started).toHaveLength(0)
    // 0.25 s is not enough lead to start on
    ScriptedWorker.latest.reply(chunk(id, 0, 0.25))
    expect(subject.waiting).toBe(true)
    ScriptedWorker.latest.reply(chunk(id, 0.25, 1))
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toBe(true)
    expect(subject.waiting).toBe(false)
    expect(started).toHaveLength(1)
    // the render falls behind: the audio runs out, the player waits there and goes on
    context.currentTime = 2
    started[0]!.node.onended!()
    expect(subject.waiting).toBe(true)
    expect(subject.position()).toBeCloseTo(1.25, 6)
    ScriptedWorker.latest.reply(chunk(id, 1.25, 2))
    expect(subject.waiting).toBe(false)
    expect(started.at(-1)).toMatchObject({ length: 2 * SR })
  })

  it('music player seeks while playing and sets the start while stopped', async () => {
    const subject = player()
    subject.render(score(), 0)
    await vi.runOnlyPendingTimersAsync()
    const id = ScriptedWorker.latest.renders.at(-1)!.id
    ScriptedWorker.latest.reply({
      id,
      kind: 'full',
      left: seconds(10),
      right: seconds(10),
      sampleRate: SR,
      ms: 1,
      rendered: 1,
    })
    subject.seek(4)
    expect(subject.at).toBe(4)
    expect(subject.position()).toBe(4)
    expect(started).toHaveLength(0)
    await subject.play()
    expect(started[0]).toMatchObject({ offset: 4, length: 10 * SR })
    subject.seek(7.5)
    expect(started[1]).toMatchObject({ offset: 7.5 })
    expect(started[0]!.node.stopped).toBeDefined()
    expect(subject.playing).toBe(true)
    // Stop goes back to the start
    subject.stop()
    expect(subject.position()).toBe(0)
  })

  it('music player seeks without overlapping sources after rendering ahead', async () => {
    const subject = player()
    const id = await begin(subject, 30)
    ScriptedWorker.latest.reply(chunk(id, 0, 1))
    await subject.play()
    renderAhead(id)
    expect(started).toHaveLength(5)
    context.currentTime = 0.1
    subject.seek(10)
    context.currentTime = 0.2
    expect(sounding()).toHaveLength(1)
    expect(sounding()[0]).toMatchObject({ offset: 10 })
    expect(started.slice(0, 5).every(({ node }) => node.disconnected)).toBe(true)
    subject.stop()
    expect(sounding()).toHaveLength(0)
    expect(started.every(({ node }) => node.disconnected)).toBe(true)
  })

  it('music player pauses at its position and resumes without overlapping sources', async () => {
    const subject = player()
    const id = await begin(subject, 30)
    ScriptedWorker.latest.reply(chunk(id, 0, 1))
    await subject.play()
    renderAhead(id)
    context.currentTime = 2.53
    subject.pause()
    expect(subject.playing).toBe(false)
    expect(subject.waiting).toBe(false)
    expect(subject.position()).toBeCloseTo(2.5)
    expect(started.every(({ node }) => node.disconnected)).toBe(true)
    context.currentTime = 10
    expect(sounding()).toHaveLength(0)
    expect(subject.position()).toBeCloseTo(2.5)
    await subject.play()
    expect(started.at(-1)).toMatchObject({ offset: 2.5 })
    context.currentTime = 10.1
    expect(sounding()).toHaveLength(1)
    subject.pause()
    subject.seek(8)
    expect(sounding()).toHaveLength(0)
    await subject.play()
    expect(started.at(-1)).toMatchObject({ offset: 8 })
    context.currentTime = 10.2
    expect(sounding()).toHaveLength(1)
    subject.setLoop({ start: 2, end: 4 })
    subject.pause()
    subject.stop()
    expect(subject.position()).toBe(2)
  })

  it('music player pause cancels pending playback and count-in', async () => {
    const subject = player()
    const id = await begin(subject, 10)
    subject.seek(3)
    const pending = subject.play()
    expect(subject.waiting).toBe(true)
    subject.pause()
    await pending
    ScriptedWorker.latest.reply(chunk(id, 0, 10))
    expect(subject.position()).toBe(3)
    expect(subject.playing).toBe(false)
    expect(subject.waiting).toBe(false)
    expect(started).toHaveLength(0)
    subject.setMetronome({ on: true, countIn: 1 })
    await subject.play()
    expect(started.length).toBeGreaterThan(1)
    context.currentTime = 0.1
    subject.pause()
    expect(subject.position()).toBe(3)
    expect(started.every(({ node }) => node.disconnected)).toBe(true)
    context.currentTime = 10
    await vi.advanceTimersByTimeAsync(1000)
    expect(sounding()).toHaveLength(0)
  })

  it('music player keeps only the latest seek while a render is pending', async () => {
    const subject = player()
    const id = await begin(subject, 30)
    ScriptedWorker.latest.reply(chunk(id, 0, 1))
    await subject.play()
    renderAhead(id)
    const next = await begin(subject, 30)
    context.currentTime = 0.1
    for (const where of [12, 18, 22]) subject.seek(where)
    expect(subject.waiting).toBe(true)
    expect(sounding()).toHaveLength(0)
    ScriptedWorker.latest.reply(chunk(id, 22, 2))
    ScriptedWorker.latest.reply(chunk(next, 12, 2))
    expect(subject.waiting).toBe(true)
    expect(started).toHaveLength(5)
    ScriptedWorker.latest.reply(chunk(next, 22, 2))
    expect(subject.waiting).toBe(false)
    expect(subject.position()).toBe(22)
    for (const where of [22.2, 22.4]) subject.seek(where)
    context.currentTime = 0.2
    expect(sounding()).toHaveLength(1)
    expect(subject.position()).toBeCloseTo(22.47)
    subject.stop()
    ScriptedWorker.latest.reply(chunk(next, 24, 6))
    ScriptedWorker.latest.reply({ id: next, kind: 'done', ms: 5, rendered: 3 })
    expect(sounding()).toHaveLength(0)
    expect(started.every(({ node }) => node.disconnected)).toBe(true)
    expect(subject.playing).toBe(false)
  })

  it.each(['seek', 'pause', 'stop', 'dispose'] as const)(
    'music player cancels every source during a render handover (%s)',
    async (action) => {
      const subject = player()
      const id = await begin(subject, 30)
      ScriptedWorker.latest.reply(chunk(id, 0, 2))
      await subject.play()
      const next = await begin(subject, 30)
      context.currentTime = 0.2
      ScriptedWorker.latest.reply(chunk(next, 0, 2))
      // The old source is scheduled to stop when the replacement starts, 30 ms later.
      expect(started[0]!.node.stopped).toBeCloseTo(0.23)
      context.currentTime = 0.21
      if (action === 'seek') subject.seek(1)
      else subject[action]()
      expect(sounding()).toHaveLength(0)
      expect(started.slice(0, 2).every(({ node }) => node.disconnected)).toBe(true)
      context.currentTime = 0.3
      expect(sounding()).toHaveLength(action === 'seek' ? 1 : 0)
    },
  )

  it('music player releases each chunk only after it ends', async () => {
    const subject = player()
    const id = await begin(subject, 30)
    ScriptedWorker.latest.reply(chunk(id, 0, 1))
    await subject.play()
    renderAhead(id)
    expect(started.every(({ node }) => !node.disconnected)).toBe(true)
    for (const { when, length, node } of started) {
      context.currentTime = when + length / SR
      node.onended!()
      expect(node.disconnected).toBe(true)
    }
    expect(subject.playing).toBe(false)
    expect(subject.position()).toBe(0)
  })

  it('music player keeps count-in and loop clicks audible and silences them on seek and stop', async () => {
    const subject = player()
    const doc = score()
    doc.global.bpm = 120
    subject.render(doc, 0)
    await vi.runOnlyPendingTimersAsync()
    const id = ScriptedWorker.latest.renders.at(-1)!.id
    ScriptedWorker.latest.reply(beginning(id, 10))
    ScriptedWorker.latest.reply(chunk(id, 0, 10))
    subject.setLoop({ start: 0, end: 2 })
    subject.setMetronome({ on: true, countIn: 1 })
    await subject.play()
    expect(started.slice(0, 4).map(({ when }) => +when.toFixed(3))).toEqual([
      0.03, 0.53, 1.03, 1.53,
    ])
    expect(started.slice(0, 4).every(({ node }) => node.stopped === undefined)).toBe(true)
    const initial = [...started]
    context.currentTime = 0.04
    expect(sounding()).toHaveLength(1)
    subject.seek(1.5)
    expect(initial.every(({ node }) => node.disconnected)).toBe(true)
    expect(started.at(-2)).toMatchObject({ offset: 1.5, loop: true, when: 0.07 })
    // Seeking skips the count-in, and the click starts with the looped score.
    expect(started.at(-1)!.when).toBe(0.07)
    context.currentTime = 0.57
    await vi.advanceTimersByTimeAsync(50)
    expect(started.at(-1)!.when).toBeCloseTo(0.57)
    subject.stop()
    expect(sounding()).toHaveLength(0)
    expect(started.every(({ node }) => node.disconnected)).toBe(true)
    expect(subject.position()).toBe(0)
  })

  // docs/spec/ai.md, Hear an AI edit before it is kept
  it('the other side of an edit joins at the same bar', async () => {
    const at = (bpm: number): MusicDoc => {
      const result = applyMusicOps(score(), [{ op: 'setGlobal', bpm }])
      if ('failure' in result) throw new Error(result.failure.error)
      return result.doc
    }
    const fast = at(120)
    const slow = at(60)
    const subject = player()
    const rendered = async (doc: MusicDoc, length: number) => {
      subject.render(doc, 0)
      await vi.advanceTimersByTimeAsync(0)
      ScriptedWorker.latest.reply({
        id: ScriptedWorker.latest.renders.at(-1)!.id,
        kind: 'full',
        left: seconds(length),
        right: seconds(length),
        sampleRate: SR,
        ms: 1,
        rendered: 1,
      })
    }
    await rendered(fast, 8)
    // one bar, looped: 2 s at 120 BPM, 4 s at 60
    subject.setLoop({ start: 0, end: 2 })
    await subject.play()
    context.currentTime = started[0]!.when + 1
    expect(subject.position()).toBeCloseTo(1, 6)
    // the other side is shown while the old one still sounds: the same beat of the bar
    subject.moveTo(fast, slow)
    subject.setLoop({ start: 0, end: 4 }, true)
    expect(started).toHaveLength(1)
    expect(subject.position()).toBeCloseTo(2, 6)
    // the old audio goes round its own loop meanwhile
    context.currentTime = started[0]!.when + 2.5
    expect(subject.position()).toBeCloseTo(1, 6)
    // there and back: exactly where it was
    subject.moveTo(slow, fast)
    subject.setLoop({ start: 0, end: 2 }, true)
    expect(started).toHaveLength(1)
    expect(subject.position()).toBeCloseTo(0.5, 6)
    subject.moveTo(fast, slow)
    subject.setLoop({ start: 0, end: 4 }, true)
    await rendered(slow, 16)
    expect(started).toHaveLength(2)
    const join = started[1]!.when - (started[0]!.when + 2)
    expect(started[1]!.offset).toBeCloseTo(join * 2, 3)
    expect(started[0]!.node.stopped).toBe(started[1]!.when)
    // from here it is the new audio's own time
    context.currentTime = started[1]!.when + 0.5
    expect(subject.position()).toBeCloseTo(started[1]!.offset + 0.5, 6)
    // stopped or paused, the place moves at once
    subject.pause()
    const paused = subject.at
    subject.moveTo(slow, fast)
    expect(subject.at).toBeCloseTo(paused / 2, 6)
  })

  it('music player clamps a seek to the active loop', async () => {
    const subject = player()
    subject.render(score(), 0)
    await vi.runOnlyPendingTimersAsync()
    const id = ScriptedWorker.latest.renders.at(-1)!.id
    ScriptedWorker.latest.reply({
      id,
      kind: 'full',
      left: seconds(10),
      right: seconds(10),
      sampleRate: SR,
      ms: 1,
      rendered: 1,
    })
    subject.setLoop({ start: 2, end: 4 })
    subject.seek(8)
    expect(subject.at).toBeGreaterThanOrEqual(2)
    expect(subject.at).toBeLessThan(4)
    subject.seek(0.5)
    expect(subject.at).toBe(2)
    await subject.play()
    expect(started[0]).toMatchObject({ offset: 2, loop: true })
  })

  it('music player asks the worker to render from a seek first', async () => {
    const subject = player()
    const id = await begin(subject, 20)
    ScriptedWorker.latest.reply(chunk(id, 0, 2))
    await subject.play()
    expect(started).toHaveLength(1)
    subject.seek(12)
    expect(subject.waiting).toBe(true)
    expect(ScriptedWorker.latest.messages.at(-1)).toEqual({ type: 'seek', id, from: 12 })
    // the old audio stops at once: nothing plays from the wrong place
    expect(started[0]!.node.stopped).toBeDefined()
    // the next render request starts from where playback is
    ScriptedWorker.latest.reply(chunk(id, 12, 1, false))
    expect(subject.waiting).toBe(false)
    expect(started.at(-1)).toMatchObject({ offset: 0, length: SR })
    expect(subject.position()).toBeCloseTo(12, 6)
    subject.render(score(), 0)
    await vi.runOnlyPendingTimersAsync()
    expect(ScriptedWorker.latest.renders.at(-1)).toMatchObject({ from: 12 })
  })

  it('a machine that fills a buffer slowly still hears one part after the other', async () => {
    const subject = player()
    const whole = async () => {
      const id = await begin(subject, 70)
      ScriptedWorker.latest.reply(chunk(id, 0, 70))
      ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
    }
    /** the parts from the `from`th on: each begins, not before now, where the one before ends */
    const follow = (from: number) => {
      const parts = started.slice(from)
      expect(parts.length).toBeGreaterThan(1)
      for (const [k, { when, offset, length }] of parts.slice(0, -1).entries())
        expect(parts[k + 1]!.when).toBeCloseTo(when + length / SR - offset, 6)
    }
    await whole()
    await subject.play()
    const fill = context.createBuffer.bind(context)
    context.createBuffer = (...args) => {
      context.currentTime += 0.1
      return fill(...args)
    }
    // a start of its own waits for its buffer and loses nothing
    let before = started.length
    const now = context.currentTime
    subject.seek(5)
    expect(started[before]).toMatchObject({ offset: 0 })
    expect(started[before]!.when).toBeGreaterThan(now + 0.1)
    follow(before)
    // an edit's sound joins where the old one is by then
    context.currentTime += 1
    before = started.length
    await whole()
    expect(started[before]!.offset).toBeGreaterThan(0)
    follow(before)
  })

  it.each([300, 1_500])(
    'music player schedules at most a minute of a piece of %i seconds ahead',
    async (length) => {
      const subject = player()
      const id = await begin(subject, length)
      for (let from = 0; from < length; from += 100)
        ScriptedWorker.latest.reply(chunk(id, from, 100))
      ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
      await subject.play(10)
      const lasts = (from = 0) => started.slice(from).map(({ length }) => length / SR)
      expect(lasts()).toEqual([30, 30])
      for (let k = 0; k < 4; k++) {
        context.currentTime = started[k]!.when + 30
        started[k]!.node.onended!()
        // the next one is there half a minute before it sounds, and joins on its sample
        expect(started).toHaveLength(k + 3)
        expect(started.at(-1)!.when).toBeCloseTo(started[0]!.when + 30 * (k + 2), 6)
        expect(subject.position()).toBeCloseTo(40 + 30 * k, 6)
      }
      // near the end, and to it
      const before = started.length
      subject.seek(length - 40)
      expect(lasts(before)).toEqual([30, 10])
      for (const { when, length: samples, node } of started.slice(before)) {
        context.currentTime = when + samples / SR
        node.onended!()
      }
      expect(subject.playing).toBe(false)
      expect(subject.position()).toBe(0)
      // a loop is one node over the loop's own sound
      subject.setLoop({ start: 100, end: 104 })
      await subject.play(101)
      const loop = started.at(-1)!
      expect(loop).toMatchObject({ loop: true, offset: 1 })
      expect(loop.node).toMatchObject({ loopStart: 0, loopEnd: 4 })
      expect(loop.length / SR).toBeCloseTo(4, 2)
    },
  )

  it.each([
    [30, 28, 34],
    [635, 664, 672],
  ])(
    'a loop of a piece of %i s from %i to %i s is silent past its end',
    async (length, start, end) => {
      const subject = player()
      const id = await begin(subject, length)
      ScriptedWorker.latest.reply(chunk(id, 0, length))
      ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
      subject.setLoop({ start, end })
      await subject.play(start + 1)
      const loop = started.at(-1)!
      expect(loop).toMatchObject({ loop: true, offset: 1 })
      expect(loop.node).toMatchObject({ loopStart: 0, loopEnd: end - start })
      expect(loop.length / SR).toBeCloseTo(end - start, 2)
      context.currentTime = loop.when + end - start
      expect(subject.position()).toBeCloseTo(start + 1, 6)
    },
  )

  describe('a long loop', () => {
    /** a render of `length` seconds whose every sample tells its place */
    async function render(subject: Player, length: number) {
      const id = await begin(subject, length)
      const all = new Float32Array(length * SR)
      for (let i = 0; i < all.length; i++) all[i] = Math.sin(i * 0.37 + (i % 9_973))
      ScriptedWorker.latest.reply({ ...chunk(id, 0, 0), left: all, right: all } as RenderReply)
      ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
    }
    /** Let `seconds` pass, each node ending when it has sounded. */
    function pass(seconds: number) {
      const until = context.currentTime + seconds
      for (;;) {
        const next = started
          .filter(({ loop, node }) => !loop && node.onended)
          .map((s) => ({ s, ends: s.when + s.length / SR - s.offset }))
          .sort((a, b) => a.ends - b.ends)[0]
        if (!next || next.ends > until) break
        context.currentTime = Math.max(context.currentTime, next.ends)
        next.s.node.onended!()
      }
      context.currentTime = until
    }
    /** what the nodes from `first` on play, sample by sample; fails on a gap or an overlap */
    function heard(first: number): Float32Array {
      const nodes = started.slice(first)
      const out = new Float32Array(nodes.reduce((sum, { length }) => sum + length, 0))
      let at = 0
      for (const { when, offset, node } of nodes) {
        expect((when - nodes[0]!.when) * SR).toBeCloseTo(at, 3)
        expect(offset).toBe(0)
        out.set(node.buffer!.samples, at)
        at += node.buffer!.samples.length
      }
      return out
    }

    it.each([
      [300, 20.00003, 170.5],
      [700, 0, 700],
      // empty bars at the end have no samples
      [100, 30, 130],
    ])(
      'of a piece of %i s, from %f to %f s, plays from parts that join sample by sample, round after round',
      async (length, start, end) => {
        const subject = player()
        await render(subject, length)
        const { left } = await subject.current()
        subject.setLoop({ start, end })
        await subject.play(start + 10)
        const begun = started[0]!.when
        const span = Math.round(end * SR) - Math.round(start * SR)
        for (let t = 0; t < 2.5 * (end - start); t += 5) {
          expect(subject.position()).toBeCloseTo(
            start + ((10 + Math.max(0, context.currentTime - begun)) % (end - start)),
            3,
          )
          // never more than a minute and a half of it beside the piece itself
          const held = started.filter(({ node }) => node.onended)
          expect(held.reduce((sum, { length }) => sum + length, 0)).toBeLessThanOrEqual(90 * SR)
          pass(5)
        }
        expect(started.every(({ loop }) => !loop)).toBe(true)
        const played = heard(0)
        expect(played.length).toBeGreaterThan(2.5 * span)
        const from = Math.round(start * SR)
        const first = Math.round((start + 10) * SR) - from
        const wrong = played.findIndex((x, i) => x !== (left[from + ((first + i) % span)] ?? 0))
        expect(wrong).toBe(-1)
        subject.stop()
        expect(sounding()).toEqual([])
      },
    )

    it('keeps the sound it has until a new render of the whole is there', async () => {
      const subject = player()
      await render(subject, 300)
      const { left } = await subject.current()
      subject.setLoop({ start: 0, end: 300 })
      await subject.play()
      pass(5)
      const id = await begin(subject, 300)
      ScriptedWorker.latest.reply(chunk(id, 0, 200))
      // parts read meanwhile, of places the new render has too
      pass(60)
      const before = started.length
      expect(before).toBe(4)
      expect(heard(0).findIndex((x, i) => x !== left[i])).toBe(-1)
      ScriptedWorker.latest.reply(chunk(id, 200, 100))
      expect(started.length).toBeGreaterThan(before)
      expect(heard(before)[0]).toBeCloseTo(0.1, 6)
      expect(subject.position()).toBeCloseTo(65, 1)
    })

    it('goes on in the loop after a page that slept through its parts', async () => {
      const subject = player()
      await render(subject, 300)
      subject.setLoop({ start: 100, end: 200 })
      await subject.play(150)
      const last = started.at(-1)!
      context.currentTime = last.when + last.length / SR + 7
      for (const { node } of [...started]) node.onended?.()
      expect(subject.playing).toBe(true)
      expect(subject.waiting).toBe(false)
      expect(subject.position()).toBeGreaterThanOrEqual(100)
      expect(subject.position()).toBeLessThan(200)
      expect(started.at(-1)!.when).toBeGreaterThan(context.currentTime)
    })
  })

  it('a long count-in leaves no gap after the first node, and a node copies its samples once', async () => {
    const subject = player()
    const doc = score()
    doc.global.bpm = 30
    subject.setMetronome({ on: false, countIn: 2 })
    subject.render(doc, 0)
    await vi.runOnlyPendingTimersAsync()
    const { id } = ScriptedWorker.latest.renders.at(-1)!
    ScriptedWorker.latest.reply(beginning(id, 75))
    ScriptedWorker.latest.reply(chunk(id, 0, 75))
    ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
    const copied = vi.spyOn(Float32Array.prototype, 'slice')
    await subject.play()
    expect(copied).not.toHaveBeenCalled()
    copied.mockRestore()
    const parts = started.filter((s) => s.length > SR)
    expect(parts[0]!.when).toBeGreaterThan(15)
    expect(parts[1]!.when).toBeCloseTo(parts[0]!.when + 30, 6)
  })

  it('an edit that keeps the length of the sound takes the new speed', async () => {
    const subject = player()
    const id = await begin(subject, 4)
    ScriptedWorker.latest.reply(chunk(id, 0, 4))
    ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
    await subject.setSpeed(0.5)
    await vi.runOnlyPendingTimersAsync()
    const slow = ScriptedWorker.latest.renders.at(-1)!
    ScriptedWorker.latest.reply({ id: slow.id, kind: 'patch', parts: [], ms: 1, rendered: 0 })
    expect(subject.duration).toBe(2)
  })

  it('music player puts an edit into the render it has, and plays on', async () => {
    const subject = player()
    const id = await begin(subject, 100)
    ScriptedWorker.latest.reply(chunk(id, 0, 100))
    // an unfinished render is nothing to build on
    subject.render(score(), 0)
    await vi.runOnlyPendingTimersAsync()
    expect(ScriptedWorker.latest.renders.at(-1)).not.toHaveProperty('have')
    const next = ScriptedWorker.latest.renders.at(-1)!.id
    ScriptedWorker.latest.reply(beginning(next, 100))
    ScriptedWorker.latest.reply(chunk(next, 0, 100))
    ScriptedWorker.latest.reply({ id: next, kind: 'done', ms: 5, rendered: 5 })
    await subject.play()
    const exported = await subject.current()
    context.currentTime = 5
    subject.render(score(), 0)
    await vi.runOnlyPendingTimersAsync()
    const edit = ScriptedWorker.latest.renders.at(-1)!
    expect(edit.have).toBe(next)
    const at = subject.position()
    const loud = seconds(4).fill(0.5)
    const parts = [{ from: 20 * SR, left: loud, right: loud }]
    ScriptedWorker.latest.reply({ id: edit.id, kind: 'patch', parts, ms: 1, rendered: 1 })
    expect(subject.rendering).toBe(false)
    expect(subject.lastRender).toMatchObject({ full: false, rendered: 1 })
    // the new sound joins 30 ms ahead
    expect(subject.position()).toBeCloseTo(at + 0.03, 6)
    const { left } = await subject.current()
    expect([19, 20, 23.9, 24].map((s) => left[s * SR]!.toFixed(1))).toEqual([
      '0.1',
      '0.5',
      '0.5',
      '0.1',
    ])
    // an export under way keeps the sound it was given
    expect(exported.left[20 * SR]).toBeCloseTo(0.1)
  })

  it('music player reports the share of the song rendered exactly while an export waits', async () => {
    const subject = player()
    const id = await begin(subject, 10)
    const shares: number[] = []
    const done = subject.current((share) => shares.push(share))
    // a quick first pass is not the file's audio yet
    ScriptedWorker.latest.reply(chunk(id, 0, 2, false))
    ScriptedWorker.latest.reply(chunk(id, 0, 4))
    ScriptedWorker.latest.reply(chunk(id, 4, 6))
    ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
    expect((await done).left.length).toBe(10 * SR)
    expect(shares).toEqual([0.4, 1])
  })

  it("music player stops waiting for an export's render when it is cancelled", async () => {
    const subject = player()
    const id = await begin(subject, 10)
    const shares: number[] = []
    const abort = new AbortController()
    const done = subject.current((share) => shares.push(share), abort.signal)
    ScriptedWorker.latest.reply(chunk(id, 0, 4))
    abort.abort()
    await expect(done).rejects.toMatchObject({ name: 'AbortError' })
    // the render goes on for playback; the cancelled export hears no more of it
    ScriptedWorker.latest.reply(chunk(id, 4, 6))
    ScriptedWorker.latest.reply({ id, kind: 'done', ms: 5, rendered: 5 })
    expect(shares).toEqual([0.4])
    expect((await subject.current()).left.length).toBe(10 * SR)
  })
})
