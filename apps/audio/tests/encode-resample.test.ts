// SPDX-License-Identifier: Apache-2.0
// docs/spec/audio.md, Formats: M4A and Ogg Opus mix down and resample in the encode Worker,
// the channel buffers moved there in a transfer list; WebCodecs then encodes on the page.
import { afterEach, expect, it, vi } from 'vitest'
import { encode } from '../src/encode/save'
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
