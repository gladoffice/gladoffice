// SPDX-License-Identifier: Apache-2.0
// Progressive playback and seeking (docs/spec/music.md, Progressive playback, Seeking):
// the player against a scripted Worker and a recording AudioContext.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newScore, type MusicDoc } from '@gladoffice/music-core'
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
  node: { onended: (() => void) | null; stopped: number | undefined }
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
    return { length, duration: length / sampleRate, copyToChannel() {} }
  }
  createBufferSource() {
    const node = {
      buffer: null as { length: number } | null,
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      onended: null as (() => void) | null,
      stopped: undefined as number | undefined,
      connect() {},
      disconnect() {},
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

/** Render request 1 of `length` seconds, progressively. */
async function begin(subject: Player, length: number) {
  subject.render(score(), 0)
  await vi.runOnlyPendingTimersAsync()
  const id = ScriptedWorker.latest.renders.at(-1)!.id
  ScriptedWorker.latest.reply({ id, kind: 'begin', length: length * SR, sampleRate: SR })
  return id
}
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
      full: true,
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
      full: true,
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
})
