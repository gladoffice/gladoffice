// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MusicRenderer, newScore, parseMusicFile, type MusicDoc } from '@gladoffice/music-core'
import { Player } from '../src/player.svelte'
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

  it('invalid numeric settings block synthesis and recover after correction', async () => {
    const invalid = score()
    invalid.global.bpm = 0
    const doc = parseMusicFile(JSON.stringify(invalid))
    // This is the review's real renderer failure, not a mocked synthesis result.
    expect(() => new MusicRenderer(8000).update(doc)).toThrow(/Invalid typed array length/)
    const subject = player()
    for (const broken of [
      doc,
      { ...score(), master: { ...doc.master, reverb: { ...doc.master.reverb, decay: -1 } } },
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

describe('music player cancellation', () => {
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

  it.each(['stop', 'dispose'] as const)(
    'stop and disposal cancel Play waiting for audio activation (%s)',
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
