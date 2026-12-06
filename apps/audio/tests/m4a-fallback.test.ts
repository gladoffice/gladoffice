// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
/// <reference types="node" />
// docs/spec/audio.md, Formats: where the browser has no AAC encoder, Save As M4A mixes,
// resamples, encodes with the bundled fdk-aac-free encoder and writes the file in the encode
// Worker; the browser's encoder is used first wherever it takes the settings.
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { availableFormats } from '../src/formats'
import { encode } from '../src/encode/save'

const fdk = vi.hoisted(() => ({
  calls: [] as { rate: number; channels: number; frames: number }[],
}))
vi.mock('@gladoffice/audio-core/encoders/fdk-aac', async (original) => {
  const real = await original<typeof import('@gladoffice/audio-core/encoders/fdk-aac')>()
  // Node cannot fetch the encoder's URL: its bytes are handed over
  const wasm = readFileSync(
    new URL('../../../packages/audio-core/src/encoders/fdk_aac.wasm', import.meta.url),
  )
  return {
    ...real,
    encodeAacPcm: (
      channels: Float32Array[],
      rate: number,
      options: Parameters<typeof real.encodeAacPcm>[2] = {},
    ) => {
      fdk.calls.push({ rate, channels: channels.length, frames: channels[0]?.length ?? 0 })
      return real.encodeAacPcm(channels, rate, { ...options, wasm })
    },
  }
})
const webcodecs = vi.hoisted(() => ({ calls: 0 }))
vi.mock('../src/encode/webcodecs', () => ({
  runEncoder: async () => {
    webcodecs.calls++
    return { packets: [{ data: new Uint8Array([0x21, 0x10, 0x04]), timestamp: 0 }] }
  },
}))

afterEach(() => {
  vi.unstubAllGlobals()
  fdk.calls.length = 0
  webcodecs.calls = 0
})

/** a Worker that runs the encode Worker's handler on this thread; its progress is recorded */
function fakeWorker() {
  const made: { url: string; message: unknown }[] = []
  const progress: number[] = []
  vi.stubGlobal('postMessage', (message: { progress?: number }) => {
    if (message.progress !== undefined) progress.push(message.progress)
  })
  // the Worker module listens when it loads; the fake calls its handler instead
  vi.stubGlobal('addEventListener', () => undefined)
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: ((event: MessageEvent) => void) | null = null
      onerror = null
      onmessageerror = null
      constructor(url: URL | string) {
        made.push({ url: String(url), message: undefined })
      }
      postMessage(message: unknown) {
        made.at(-1)!.message = message
        void import('../src/encode/worker').then(async ({ handle }) => {
          const { answer } = await handle(message as Parameters<typeof handle>[0])
          this.onmessage?.({ data: answer } as MessageEvent)
        })
      }
      terminate() {}
    },
  )
  return { made, progress }
}

const browserAac = (yes: boolean) => {
  vi.stubGlobal('AudioData', class {})
  vi.stubGlobal('AudioEncoder', {
    isConfigSupported: async (config: AudioEncoderConfig) => ({
      supported: yes && config.codec === 'mp4a.40.2',
    }),
  })
}

it('Save As offers M4A with the bundled AAC encoder where the browser has none', async () => {
  browserAac(false)
  expect((await availableFormats(48000, 2)).map((f) => f.id)).toContain('m4a')
  vi.stubGlobal('WebAssembly', undefined)
  expect((await availableFormats(48000, 2)).map((f) => f.id)).not.toContain('m4a')
})

it('Save As M4A without the browser AAC encoder encodes in the encode Worker with the bundled one', async () => {
  const { made, progress } = fakeWorker()
  browserAac(false)
  const bytes = await encode('m4a', [new Float32Array(22050).fill(0.1)], 22050)
  // one job: mix, resample, encode and write, in the Worker; the page's encoder is not used
  expect(made).toHaveLength(1)
  expect(made[0]!.url).toMatch(/\/encode\/worker\.ts\b/)
  expect(made[0]!.message).toMatchObject({ id: 'm4a', rate: 22050 })
  expect(webcodecs.calls).toBe(0)
  expect(fdk.calls).toEqual([{ rate: 48000, channels: 1, frames: 48000 }])
  expect(progress.at(-1)).toBe(1)
  expect(new TextDecoder().decode(bytes.subarray(4, 8))).toBe('ftyp')
  // the edit list hides the bundled encoder's 1,600 samples of priming
  const elst = new TextDecoder('latin1').decode(bytes).indexOf('elst') - 4
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  expect(view.getUint32(elst + 16)).toBe(48000)
  expect(view.getUint32(elst + 20)).toBe(1600)
})

it('Save As M4A uses the browser AAC encoder first', async () => {
  const { made } = fakeWorker()
  browserAac(true)
  await encode('m4a', [new Float32Array(4410)], 44100)
  expect(made).toHaveLength(0)
  expect(webcodecs.calls).toBe(1)
  expect(fdk.calls).toEqual([])
})
