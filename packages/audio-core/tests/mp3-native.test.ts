// SPDX-License-Identifier: Apache-2.0
// The desktop app's native MP3 encoder (docs/spec/native-compute.md, MP3 encoding): its call,
// and the WebAssembly's file it must equal byte for byte (apps/desktop/native/core/src/
// native/mp3.rs reads the same fixture). UPDATE_FIXTURES=1 rewrites it after a change of the encoder.
import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { NATIVE_MP3_FRAMES, encodeAudio, nativeMp3 } from '../src/encoders/encode'
import { encodeMp3 } from '../src/encoders/mp3'
import { MP3_TOO_LONG } from '../src/model'

const wasm = readFileSync(new URL('../src/encoders/rusty_mp3.wasm', import.meta.url))

/** mp3.rs's `tone`: interleaved values exact in f32 (k / 1024) */
function tone(frames: number): [Float32Array, Float32Array] {
  const left = new Float32Array(frames)
  const right = new Float32Array(frames)
  for (let i = 0; i < frames * 2; i++)
    (i % 2 ? right : left)[i >> 1] = (((i * 37) % 2001) - 1000) / 1024
  return [left, right]
}

describe('native MP3', () => {
  it('the fixture is the WebAssembly encoder’s file for the tone', async () => {
    const file = new URL('./fixtures/tone-1s-128.mp3', import.meta.url)
    const encoded = await encodeAudio(tone(44100), 44100, 'mp3', { wasm, kbps: 128 })
    if (process.env.UPDATE_FIXTURES) writeFileSync(file, encoded)
    expect(Buffer.from(encoded).equals(readFileSync(file))).toBe(true)
  })

  it('the mono fixture is the encoder’s file for one channel at 22.05 kHz', async () => {
    // e2e/web/save-over-original.spec.ts opens it: Playwright cannot import the encoder
    const file = new URL('./fixtures/tone-1s-mono-22050-64.mp3', import.meta.url)
    const encoded = await encodeMp3({ left: tone(22050)[0], sampleRate: 22050 }, wasm, 64)
    if (process.env.UPDATE_FIXTURES) writeFileSync(file, encoded)
    expect(Buffer.from(encoded).equals(readFileSync(file))).toBe(true)
  })

  it('the call carries the stereo samples interleaved, the rate and the bitrate', async () => {
    const mono = new Float32Array([0.5, -0.25])
    const [command, pcm, meta] = (await nativeMp3([mono], 48000, 128))!
    expect(command).toBe('native_mp3_encode')
    expect([...new Float32Array(pcm.buffer)]).toEqual([0.5, 0.5, -0.25, -0.25])
    expect(meta).toEqual({ rate: 48000, kbps: 128, channels: 2 })
    expect((await nativeMp3(tone(4), 44100))![2]).toEqual({ rate: 44100, kbps: 192, channels: 2 })
  })

  it('in place, a mono sound goes as one channel at its own MPEG rate', async () => {
    // docs/spec/audio.md, Bitrate: an MP3 written back into itself keeps its layout
    const mono = new Float32Array([0.5, -0.25])
    const [, pcm, meta] = (await nativeMp3([mono], 22050, 64, true))!
    expect([...new Float32Array(pcm.buffer)]).toEqual([0.5, -0.25])
    expect(meta).toEqual({ rate: 22050, kbps: 64, channels: 1 })
    expect((await nativeMp3(tone(4), 8000, 32, true))![2]).toEqual({
      rate: 8000,
      kbps: 32,
      channels: 2,
    })
  })

  it('a rate the MP3 does not keep is left to the Worker, which resamples off the page', async () => {
    expect(await nativeMp3(tone(4), 22050)).toBeNull()
    expect(await nativeMp3(tone(4), 96000, 128, true)).toBeNull()
  })

  it('a sound past 1 GiB of stereo samples (about 46 minutes at 48 kHz) stays in the Worker', async () => {
    const long = (frames: number) => [{ length: frames } as Float32Array]
    expect(await nativeMp3(long(NATIVE_MP3_FRAMES + 1), 48000)).toBeNull()
    expect(NATIVE_MP3_FRAMES * 8).toBe(1 << 30)
  })

  it('the WebAssembly encoder takes the samples over, and a sound past its memory says so', async () => {
    // area review 2026-12-17: two copies of the samples, then "unreachable" past about 90 min
    const freed: number[] = []
    const codec = (encode: () => number) => ({
      memory: new WebAssembly.Memory({ initial: 1 }),
      alloc_pcm: () => 64,
      free_pcm: (ptr: number) => freed.push(ptr),
      encode_mp3: encode,
      mp3_ptr: () => 0,
      mp3_len: () => 4,
      free_mp3: () => {},
    })
    const instantiate = vi.spyOn(WebAssembly, 'instantiate')
    instantiate.mockResolvedValueOnce({ instance: { exports: codec(() => 8) } } as never)
    await encodeMp3({ left: tone(4)[0], right: tone(4)[1], sampleRate: 44100 }, wasm)
    expect(freed).toEqual([])
    instantiate.mockResolvedValueOnce({
      instance: {
        exports: codec(() => {
          throw new WebAssembly.RuntimeError('unreachable')
        }),
      },
    } as never)
    await expect(
      encodeMp3({ left: tone(4)[0], right: tone(4)[1], sampleRate: 44100 }, wasm),
    ).rejects.toThrow(MP3_TOO_LONG)
    expect(freed).toEqual([])
    instantiate.mockRestore()
  })
})
