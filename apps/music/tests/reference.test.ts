// SPDX-License-Identifier: Apache-2.0
// The reference recording in the editor (docs/spec/music/reference.md).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { newScore, type MusicReference } from '@gladoffice/music-core'
import { sha256Hex } from '@gladoffice/platform/sha256'
import { MusicController } from '../src/controller.svelte'
import type { Player } from '../src/player.svelte'
import { closeRecording, recording, ReferencePlayback, takeFile } from '../src/reference/recording'
import ReferenceStrip from '../src/reference/ReferenceStrip.svelte'

// the device's IndexedDB, kept across module loads as a browser keeps it across visits
const { saved } = vi.hoisted(() => ({ saved: new Map<string, unknown>() }))
vi.mock('@gladoffice/platform/storage', () => ({
  IndexedDbStorage: class {
    get = async (_store: string, key: string) => saved.get(key)
    write = async (mutations: { key: string; value?: unknown; delete?: boolean }[]) => {
      for (const m of mutations) {
        if (m.delete) saved.delete(m.key)
        else saved.set(m.key, m.value)
      }
    }
  },
}))
vi.mock('@gladoffice/platform/content-digest', () => ({
  contentDigest: async (bytes: Uint8Array) => sha256Hex(bytes),
}))

/** a decoder that reads the bytes as samples, one channel */
class FakeContext {
  async decodeAudioData(data: ArrayBuffer) {
    const samples = Float32Array.from(new Uint8Array(data), (b) => b / 255)
    return {
      numberOfChannels: 1,
      length: samples.length,
      sampleRate: 44_100,
      getChannelData: () => samples,
    }
  }
}

const player = { follower: null, playing: false, setScoreLevel() {} } as unknown as Player
const file = (bytes: number[], name: string) =>
  Object.assign(new Blob([new Uint8Array(bytes)]), { name }) as File

beforeEach(() => {
  saved.clear()
  vi.stubGlobal('OfflineAudioContext', FakeContext)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

it('reference store restores the bytes by hash', async () => {
  const controller = new MusicController(newScore('Song'))
  expect(await takeFile(controller, file([10, 20, 30], 'take.wav'))).toBe(false)
  const reference = controller.doc.reference!
  expect(reference).toMatchObject({ name: 'take.wav', size: 3, offsetMs: 0, volume: 1 })
  expect(reference.hash).toBe(sha256Hex(new Uint8Array([10, 20, 30])))
  // Replace: another recording, one undoable step; Undo brings the first one back, read
  // from storage by its hash
  expect(await takeFile(controller, file([7], 'next.wav'))).toBe(true)
  expect(await recording('f'.repeat(64))).toBeUndefined()
  expect(controller.undo()).toBe(true)
  expect(controller.doc.reference?.name).toBe('take.wav')
  await vi.waitFor(() => expect(saved.has(reference.hash)).toBe(true))
  const buffer = await recording(reference.hash)
  expect([...buffer!.getChannelData(0)].map((x) => Math.round(x * 255))).toEqual([10, 20, 30])
  expect(controller.undo()).toBe(true)
  expect(controller.doc.reference).toBeUndefined()
  closeRecording(controller)
})

it('Remove deletes the stored recording, Undo writes it back and closing drops it', async () => {
  const controller = new MusicController(newScore('Song'))
  await takeFile(controller, file([1, 2, 3], 'take.wav'))
  const hash = controller.doc.reference!.hash
  expect(saved.get(hash)).toEqual(new Uint8Array([1, 2, 3]))
  controller.apply([{ op: 'clearReference' }])
  await vi.waitFor(() => expect(saved.has(hash)).toBe(false))
  controller.undo()
  // the strip reads it at once, before the bytes are written back
  const back = await recording(hash)
  expect([...back!.getChannelData(0)].map((x) => Math.round(x * 255))).toEqual([1, 2, 3])
  await vi.waitFor(() => expect(saved.get(hash)).toEqual(new Uint8Array([1, 2, 3])))
  controller.redo()
  await vi.waitFor(() => expect(saved.has(hash)).toBe(false))
  // the tab closes: what only its history held is gone with it
  closeRecording(controller)
  controller.undo()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(saved.has(hash)).toBe(false)
})

it('a recording another open song uses is not deleted', async () => {
  const first = new MusicController(newScore('A'))
  const second = new MusicController(newScore('B'))
  await takeFile(first, file([5, 6], 'take.wav'))
  await takeFile(second, file([5, 6], 'take.wav'))
  const hash = first.doc.reference!.hash
  first.apply([{ op: 'clearReference' }])
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(saved.has(hash)).toBe(true)
  // the last song that used it lets it go
  second.apply([{ op: 'clearReference' }])
  await vi.waitFor(() => expect(saved.has(hash)).toBe(false))
  closeRecording(first)
  closeRecording(second)
})

it('reference strip offers Choose file when the bytes are missing', async () => {
  const doc = newScore('Song')
  doc.reference = {
    name: 'gone.wav',
    hash: 'e'.repeat(64),
    size: 3,
    offsetMs: 500,
    volume: 1,
    muted: false,
  }
  const controller = new MusicController(doc)
  const target = document.body.appendChild(document.createElement('div'))
  const strip = mount(ReferenceStrip, { target, props: { controller, player, lang: 'en' } })
  await vi.waitFor(() =>
    expect(target.textContent).toContain('Reference audio gone.wav is not on this device'),
  )
  const choose = [...target.querySelectorAll('button')].find(
    (b) => b.textContent === 'Choose file…',
  )
  expect(choose).toBeTruthy()
  // another file: taken, with a notice; its hash and size are written, the offset kept
  const input = target.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(input, 'files', { value: [file([1, 2, 3, 4], 'other.wav')] })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await vi.waitFor(() => expect(target.textContent).toContain('not the same file'))
  expect(controller.doc.reference).toMatchObject({ name: 'other.wav', size: 4, offsetMs: 500 })
  await tick()
  flushSync()
  expect(target.textContent).not.toContain('is not on this device')
  unmount(strip)
})

it('reference strip reads the same file chosen again', async () => {
  const bytes = [1, 2, 3]
  const doc = newScore('Song')
  doc.reference = {
    name: 'take.wav',
    hash: sha256Hex(new Uint8Array(bytes)),
    size: 3,
    offsetMs: 0,
    volume: 1,
    muted: false,
  }
  const controller = new MusicController(doc)
  const target = document.body.appendChild(document.createElement('div'))
  const strip = mount(ReferenceStrip, { target, props: { controller, player, lang: 'en' } })
  await vi.waitFor(() => expect(target.textContent).toContain('is not on this device'))
  const input = target.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(input, 'files', { value: [file(bytes, 'take.wav')] })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await vi.waitFor(() => expect(target.querySelector('[role="slider"]')).toBeTruthy())
  expect(target.textContent).not.toContain('not the same file')
  unmount(strip)
})

/** an audio context that records what the follower schedules */
function scheduling() {
  const sources: {
    loop: boolean
    loopStart: number
    loopEnd: number
    started: number[]
    stopped: (number | undefined)[]
  }[] = []
  const gains: { gain: { value: number } }[] = []
  const context = {
    destination: {},
    createGain() {
      const gain = { gain: { value: 1 }, connect() {}, context }
      gains.push(gain)
      return gain
    },
    createBufferSource() {
      const source = {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        started: [] as number[],
        stopped: [] as (number | undefined)[],
        onended: null,
        connect() {},
        disconnect() {},
        start(...args: number[]) {
          source.started = args
        },
        stop(when?: number) {
          source.stopped.push(when)
        },
      }
      sources.push(source)
      return source
    },
  } as unknown as AudioContext
  return { context, sources, gains }
}

const take = (offsetMs: number, extra: Partial<MusicReference> = {}): MusicReference => ({
  name: 'take.wav',
  hash: 'a'.repeat(64),
  size: 1,
  offsetMs,
  volume: 0.8,
  muted: false,
  ...extra,
})

it('reference playback follows the score clock through seeks, a lead-in and loops it covers', () => {
  const levels: number[] = []
  const host = {
    follower: null,
    setScoreLevel: (level: number) => levels.push(level),
  } as unknown as Player
  const follower = new ReferencePlayback(host)
  expect(host.follower).toBe(follower)
  follower.buffer = { duration: 60 } as AudioBuffer
  const { context, sources, gains } = scheduling()
  // bar 1 is 2 s into the recording: the score's 10 s is its 12 s
  follower.set(take(2000), 'both')
  follower.start(context, 5, 10, null)
  expect(sources[0]!.started).toEqual([5, 12])
  expect(gains[0]!.gain.value).toBe(0.8)
  // the recording starts 3 s after bar 1: a start at 1 s waits 2 s for it
  follower.set(take(-3000), 'both')
  follower.start(context, 5, 1, null)
  expect(sources[1]!.started).toEqual([7])
  // a loop it covers loops with the score, in the recording's time
  follower.set(take(2000), 'both')
  follower.start(context, 5, 4, { start: 4, end: 8 })
  expect(sources[2]).toMatchObject({ loop: true, loopStart: 6, loopEnd: 10, started: [5, 6] })
  // a loop it does not cover would drift: the score plays it alone
  follower.start(context, 5, 50, { start: 50, end: 59 })
  follower.set(take(-3000), 'both')
  follower.start(context, 5, 0, { start: 0, end: 4 })
  expect(sources).toHaveLength(3)
  // one gain for every start in one context; stop stops each scheduled node
  expect(gains).toHaveLength(1)
  follower.stop(9)
  for (const source of sources) expect(source.stopped).toEqual([9])
  expect(levels.every((level) => level === 1)).toBe(true)
})

it('reference playback silences the recording when muted or Score only, the score when Reference only', () => {
  const levels: number[] = []
  const host = {
    follower: null,
    setScoreLevel: (level: number) => levels.push(level),
  } as unknown as Player
  const follower = new ReferencePlayback(host)
  follower.buffer = { duration: 60 } as AudioBuffer
  const { context, gains } = scheduling()
  follower.set(take(0), 'both')
  follower.start(context, 0, 0, null)
  const gain = gains[0]!.gain
  expect([gain.value, levels.at(-1)]).toEqual([0.8, 1])
  // the change reaches the playing recording at once
  follower.set(take(0), 'score')
  expect([gain.value, levels.at(-1)]).toEqual([0, 1])
  follower.set(take(0), 'reference')
  expect([gain.value, levels.at(-1)]).toEqual([0.8, 0])
  follower.set(take(0, { muted: true }), 'reference')
  expect(gain.value).toBe(0)
  follower.set(take(0, { muted: true }), 'both')
  expect([gain.value, levels.at(-1)]).toEqual([0, 1])
  // closing the recording gives the score its sound back
  follower.set(take(0), 'reference')
  follower.dispose()
  expect(host.follower).toBeNull()
  expect(levels.at(-1)).toBe(1)
})
