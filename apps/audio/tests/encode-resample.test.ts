// SPDX-License-Identifier: Apache-2.0
// docs/spec/audio.md, Formats: M4A and Ogg Opus mix down and resample in the encode Worker,
// the channel buffers moved there in a transfer list; WebCodecs then encodes on the page.
import { afterEach, expect, it, vi } from 'vitest'
import { AudioDoc, noteSpeakers, speakersOf } from '@gladoffice/audio-core'
import { decodeProject, readProject } from '@gladoffice/audio-core/project'
import { encode, prepare } from '../src/encode/save'
import { saveProject } from '../src/project'
import { stubOpusEncoder } from '../../../packages/audio-core/tests/opus-fake'

const aac = vi.hoisted(() => ({ calls: [] as { rate: number; frames: number[] }[] }))
vi.mock('../src/encode/webcodecs', () => ({
  runEncoder: async (config: { sampleRate: number }, channels: Float32Array[]) => {
    aac.calls.push({ rate: config.sampleRate, frames: channels.map((c) => c.length) })
    return { packets: [{ data: new Uint8Array([0x21, 0x10, 0x04]), timestamp: 0 }] }
  },
}))

afterEach(() => {
  vi.unstubAllGlobals()
  aac.calls.length = 0
})

/** a Worker that runs the encode Worker's own handler on this thread, or never answers */
function fakeWorker({ answers = true } = {}) {
  const made: {
    url: string
    message: unknown
    transfer: Transferable[]
    terminated: boolean
  }[] = []
  class FakeWorker {
    onmessage: ((event: MessageEvent) => void) | null = null
    onerror = null
    onmessageerror = null
    private record: (typeof made)[number]
    constructor(url: URL | string) {
      this.record = { url: String(url), message: undefined, transfer: [], terminated: false }
      made.push(this.record)
    }
    postMessage(message: unknown, transfer: Transferable[] = []) {
      this.record.message = message
      this.record.transfer = transfer
      if (!answers) return
      void import('../src/encode/worker').then(async ({ handle }) => {
        const { answer } = await handle(message as Parameters<typeof handle>[0])
        if (!this.record.terminated) this.onmessage?.({ data: answer } as MessageEvent)
      })
    }
    terminate() {
      this.record.terminated = true
    }
  }
  vi.stubGlobal('Worker', FakeWorker)
  return made
}

it('Save As Ogg Opus resamples in the encode Worker and moves the channel buffers there', async () => {
  const made = fakeWorker()
  stubOpusEncoder()
  const channels = [new Float32Array(44100), new Float32Array(44100)]
  const bytes = await encode('ogg', channels, 44100)
  expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('OggS')
  expect(made).toHaveLength(1)
  expect(made[0]!.url).toMatch(/\/encode\/worker\.ts\b/)
  expect(made[0]!.message).toMatchObject({ prepare: { count: 2, to: 48000 }, rate: 44100 })
  // the buffers travel in the transfer list, not as a copy
  expect(made[0]!.transfer).toEqual(channels.map((c) => c.buffer))
})

it('Save As M4A at a rate AAC does not take resamples in the encode Worker', async () => {
  const made = fakeWorker()
  vi.stubGlobal('AudioData', class {})
  vi.stubGlobal('AudioEncoder', { isConfigSupported: async () => ({ supported: true }) })
  await encode('m4a', [new Float32Array(22050)], 22050)
  expect(made).toHaveLength(1)
  expect(made[0]!.message).toMatchObject({ prepare: { count: 1, to: 48000 }, rate: 22050 })
  expect(aac.calls).toEqual([{ rate: 48000, frames: [48000] }])
  // a rate AAC takes as it is needs no Worker
  await encode('m4a', [new Float32Array(4410)], 44100)
  expect(made).toHaveLength(1)
  expect(aac.calls[1]).toEqual({ rate: 44100, frames: [4410] })
})

it('the encode Worker mixes surround down by the speakers its file names', async () => {
  const made = fakeWorker()
  const lfe = new Float32Array(441).fill(1)
  const quiet = new Float32Array(441)
  const threeOne = noteSpeakers([quiet, quiet, quiet, lfe], 0x0f)
  const channels = await prepare(threeOne, 44100, 2, 48000)
  expect(made).toHaveLength(1)
  expect(channels.map((c) => Math.max(...c))).toEqual([0, 0])
  // resampled with all its channels, it still names them
  expect(
    speakersOf(
      await prepare(noteSpeakers([quiet, quiet, quiet, lfe.slice()], 0x0f), 44100, 4, 48000),
    ),
  ).toBe(0x0f)
})

it('Cancel during the resample terminates the encode Worker', async () => {
  const made = fakeWorker({ answers: false })
  stubOpusEncoder()
  const abort = new AbortController()
  const saving = encode('ogg', [new Float32Array(44100)], 44100, { signal: abort.signal })
  await vi.waitFor(() => expect(made[0]?.message).toBeDefined())
  abort.abort()
  await expect(saving).rejects.toMatchObject({ name: 'AbortError' })
  expect(made[0]!.terminated).toBe(true)
})

it("a project's sounds and ZIP are made in the encode Worker, a sound once, and the document keeps its samples", async () => {
  const made = fakeWorker()
  const sound = Float32Array.from({ length: 4410 }, (_, i) => Math.sin(i / 9) / 2)
  const track = AudioDoc.newTrack('A', [{ source: [sound], offset: 0, length: 4410, at: 0 }])
  const doc = new AudioDoc(44100, 1, [track])
  const bytes = await saveProject(doc, { bits: 16 })
  const jobs = () => made.map(({ message }) => Object.keys(message as object)[0])
  expect(jobs()).toEqual(['render', 'pack'])
  expect(made[0]!.transfer).not.toContain(sound.buffer)
  const back = await decodeProject(await readProject(bytes))
  expect(back.doc.tracks[0]!.clips[0]!.source[0]![100]).toBeCloseTo(sound[100]!, 5)
  expect(await saveProject(doc, { bits: 16 })).toEqual(bytes)
  expect(jobs()).toEqual(['render', 'pack', 'pack'])
})

it('a stopped recovery copy of a project terminates the encode Worker', async () => {
  const made = fakeWorker({ answers: false })
  const stop = new AbortController()
  const track = AudioDoc.newTrack('A', [
    { source: [new Float32Array(4410).fill(0.1)], offset: 0, length: 4410, at: 0 },
  ])
  const copy = saveProject(new AudioDoc(44100, 1, [track]), { bits: 16 }, stop.signal)
  await vi.waitFor(() => expect(made[0]?.message).toBeDefined())
  stop.abort()
  await expect(copy).rejects.toMatchObject({ name: 'AbortError' })
  expect(made[0]!.terminated).toBe(true)
})
