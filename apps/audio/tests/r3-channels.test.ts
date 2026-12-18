// SPDX-License-Identifier: Apache-2.0
// Import audio resamples only the fewer channels (docs/format/gladaudio.md, Media): a file of
// more channels than the project is mixed down first, one of fewer is spread after.
import { describe, expect, it, vi } from 'vitest'
import { click, open, pickNext, RATE, setup, soundFile, ui } from './harness'

// the channel counts each resample was asked for
const resampled = vi.hoisted(() => [] as number[])
vi.mock('@gladoffice/audio-core', async (original) => {
  const real = await original<typeof import('@gladoffice/audio-core')>()
  return {
    ...real,
    resample: (channels: Float32Array[], from: number, to: number) => {
      resampled.push(channels.length)
      return real.resample(channels, from, to)
    },
  }
})

// a file of one byte decodes as that many channels at twice the project's rate (the
// browser's decoder is absent in tests)
vi.mock('../src/decode', async (original) => {
  const real = await original<typeof import('../src/decode')>()
  return {
    ...real,
    decodeAudio: async (bytes: Uint8Array, options?: Parameters<typeof real.decodeAudio>[1]) => {
      if (bytes.length !== 1) return real.decodeAudio(bytes, options)
      return {
        channels: Array.from({ length: bytes[0]! }, () => new Float32Array(2 * RATE).fill(0.1)),
        sampleRate: 2 * RATE,
        bits: 16 as const,
      }
    },
  }
})

setup()

async function importInto(projectChannels: number, fileChannels: number) {
  await open(soundFile(Array.from({ length: projectChannels }, () => new Float32Array(RATE))))
  resampled.length = 0
  pickNext(new File([new Uint8Array([fileChannels])], 'take.bin'))
  click('toolbar.importAudio')
  await vi.waitFor(() => expect(ui.host.querySelectorAll('.au-track')).toHaveLength(2))
}

describe('Import audio channels', () => {
  it('a mono file into an eight-channel project is resampled before it is spread', async () => {
    await importInto(8, 1)
    expect(resampled).toEqual([1])
  })

  it('an eight-channel file into a mono project is mixed down before it is resampled', async () => {
    await importInto(1, 8)
    expect(resampled).toEqual([1])
  })

  it('an imported file is fitted to the project in the encode Worker', async () => {
    const jobs: unknown[] = []
    // the encode Worker's own handler, on this thread
    vi.stubGlobal(
      'Worker',
      class {
        onmessage: ((event: MessageEvent) => void) | null = null
        onerror = null
        onmessageerror = null
        postMessage(message: unknown) {
          jobs.push(message)
          void import('../src/encode/worker').then(async ({ handle }) => {
            const { answer } = await handle(message as Parameters<typeof handle>[0])
            this.onmessage?.({ data: answer } as MessageEvent)
          })
        }
        terminate() {}
      },
    )
    try {
      await importInto(2, 1)
      expect(jobs).toMatchObject([{ prepare: { count: 2, to: RATE }, rate: 2 * RATE }])
      expect(resampled).toEqual([1])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
