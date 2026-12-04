// SPDX-License-Identifier: Apache-2.0
// The bundled AAC-LC encoder (docs/spec/video.md, 4 › MP4 sound is AAC; owner decision,
// 2026-12-02): fdk-aac-free in WebAssembly, registered with Mediabunny only where the
// browser's encoder refuses AAC. Node has no WebCodecs: the files are checked by their
// AudioSpecificConfig, packets and edit list, and decoded with FFmpeg where it is installed.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSource,
  BufferSource,
  BufferTarget,
  EncodedPacketSink,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  canEncodeAudio,
} from 'mediabunny'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nativeAac } from '../src/encoders/aac-choice'
import { aacFallbackRuns, registerAacFallback } from '../src/encoders/aac-fallback'
import {
  aacModule,
  createAacStream,
  encodeAacPcm,
  interleave,
  unitSpan,
} from '../src/encoders/fdk-aac'

const wasm = readFileSync(new URL('../src/encoders/fdk_aac.wasm', import.meta.url))

afterEach(() => vi.unstubAllGlobals())

/** a 1 kHz tone on the left, 440 Hz on the right, at half scale */
function tone(frames: number, sampleRate: number): [Float32Array, Float32Array] {
  const left = new Float32Array(frames)
  const right = new Float32Array(frames)
  for (let i = 0; i < frames; i++) {
    left[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / sampleRate)
    right[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate)
  }
  return [left, right]
}

/**
 * an M4A of `frames` samples of the tone, written by Mediabunny in chunks of `chunk`, the
 * sound starting at `start` s
 */
async function writeM4a(frames: number, sampleRate: number, chunk = 4096, start = 0) {
  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
  // a bitrate (a bare number would be a quality level)
  const source = new AudioSampleSource({ codec: 'aac', quality: new Quality({ bitrate: 192000 }) })
  output.addAudioTrack(source)
  await output.start()
  const channels = tone(frames, sampleRate)
  for (let from = 0; from < frames; from += chunk) {
    const to = Math.min(frames, from + chunk)
    const sample = new AudioSample({
      data: interleave(channels, from, to),
      format: 'f32',
      numberOfChannels: 2,
      sampleRate,
      timestamp: start + from / sampleRate,
    })
    await source.add(sample)
    sample.close()
  }
  await output.finalize()
  return new Uint8Array(target.buffer!)
}

/** the sound track's packets: bytes, times and the decoder configuration, not the file's clock */
async function packets(bytes: Uint8Array) {
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS })
  try {
    const track = (await input.getPrimaryAudioTrack())!
    const list: { data: number[]; timestamp: number; duration: number }[] = []
    for await (const packet of new EncodedPacketSink(track).packets())
      list.push({ data: [...packet.data], timestamp: packet.timestamp, duration: packet.duration })
    const config = (await track.getDecoderConfig())!
    const d = config.description!
    const asc = ArrayBuffer.isView(d)
      ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength)
      : new Uint8Array(d)
    return {
      list,
      config: { ...config, description: [...asc] },
      duration: await track.computeDuration(),
    }
  } finally {
    input.dispose()
  }
}

/** the first box of `type` in `bytes` (a plain search: the boxes this test needs are unique) */
function box(bytes: Uint8Array, type: string): DataView | null {
  const name = new TextEncoder().encode(type)
  for (let i = 4; i + 4 <= bytes.length; i++)
    if (name.every((b, j) => bytes[i + j] === b)) {
      const view = new DataView(bytes.buffer, bytes.byteOffset + i - 4)
      return new DataView(bytes.buffer, bytes.byteOffset + i - 4, view.getUint32(0))
    }
  return null
}

describe('fdk-aac', () => {
  it('the bundled encoder writes AAC-LC with a 1,600-sample priming', async () => {
    const module = await aacModule(wasm)
    for (const [sampleRate, channels, asc] of [
      [48000, 2, [0x11, 0x90]],
      [44100, 2, [0x12, 0x10]],
      [48000, 1, [0x11, 0x88]],
    ] as const) {
      const stream = await createAacStream(module, { sampleRate, channels })
      // AudioSpecificConfig: object type 2 (AAC-LC), the rate's index, the channel count
      expect([...stream.asc]).toEqual(asc)
      expect(stream.frameLength).toBe(1024)
      expect(stream.delay).toBe(1600)
      const frames = sampleRate
      const pcm = interleave(tone(frames, sampleRate).slice(0, channels), 0, frames)
      const units = [...stream.encode(pcm), ...stream.flush()]
      // every input sample and the priming are in a unit; no more than one unit of tail
      const needed = Math.ceil((frames + stream.delay) / 1024)
      expect(units.length).toBeGreaterThanOrEqual(needed)
      expect(units.length).toBeLessThanOrEqual(needed + 1)
      // a raw access unit: no ADTS header, which starts with the 0xFFF sync word
      expect(units.some((u) => u[0] === 0xff && (u[1]! & 0xf0) === 0xf0)).toBe(false)
      // constant 192 kbit/s, within a few percent over the whole second
      const bits = units.reduce((n, u) => n + u.length * 8, 0)
      expect(bits / ((units.length * 1024) / sampleRate)).toBeGreaterThan(192000 * 0.9)
      expect(bits / ((units.length * 1024) / sampleRate)).toBeLessThan(192000 * 1.1)
    }
  })

  it('the last access units are cut at the last real sample', () => {
    // 2,000 samples with 1,600 of priming: units start at -1,600, -576, 448, 1,472, 2,496
    expect(unitSpan(0, 1024, 1600, 2000)).toEqual({ start: -1600, frames: 1024 })
    expect(unitSpan(3, 1024, 1600, 2000)).toEqual({ start: 1472, frames: 528 })
    expect(unitSpan(4, 1024, 1600, 2000)).toEqual({ start: 2496, frames: 0 })
    // before the end is known every unit is whole
    expect(unitSpan(4, 1024, 1600)).toEqual({ start: 2496, frames: 1024 })
  })

  it('non-finite and out-of-range samples do not break the encoder', async () => {
    const stream = await createAacStream(await aacModule(wasm), { sampleRate: 48000, channels: 2 })
    const pcm = new Float32Array(4096).fill(Number.NaN)
    pcm.fill(Number.POSITIVE_INFINITY, 1024, 2048)
    pcm.fill(8, 2048, 3072)
    expect(() => [...stream.encode(pcm), ...stream.flush()]).not.toThrow()
  })

  it('a whole sound is encoded with progress, and a cancel stops it', async () => {
    const shares: number[] = []
    const result = await encodeAacPcm(tone(3 * 48000, 48000), 48000, {
      wasm,
      progress: (share) => shares.push(share),
    })
    expect(result.delay).toBe(1600)
    expect(result.packets.length).toBe(Math.ceil((3 * 48000 + 1600) / 1024))
    expect(shares.at(-1)).toBe(1)
    expect(shares.length).toBeGreaterThan(2)
    const abort = new AbortController()
    const cancelled = encodeAacPcm(tone(3 * 48000, 48000), 48000, {
      wasm,
      progress: (share) => {
        if (share > 0.3) abort.abort()
        abort.signal.throwIfAborted()
      },
    })
    await expect(cancelled).rejects.toThrow()
  })
})

describe('registerAacFallback', () => {
  it('registers nothing where the browser encodes AAC', async () => {
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: async (config: AudioEncoderConfig) => ({
        supported: config.codec === 'mp4a.40.2',
      }),
    })
    expect(await nativeAac(48000, 2)).toBe(true)
    expect(await registerAacFallback({ wasm })).toBe(true)
    // Node's Mediabunny has no AudioEncoder of its own to ask: nothing registered, no AAC
    vi.unstubAllGlobals()
    expect(await canEncodeAudio('aac', { sampleRate: 44100, numberOfChannels: 1 })).toBe(false)
  })

  it('offline before the encoder was ever loaded, AAC is not offered', async () => {
    vi.resetModules()
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    const fresh = await import('../src/encoders/aac-fallback')
    expect(await fresh.registerAacFallback({ native: false })).toBe(false)
    // without WebAssembly neither
    vi.stubGlobal('WebAssembly', undefined)
    expect(await fresh.registerAacFallback({ wasm, native: false })).toBe(false)
  })

  it('writes an MP4 with AAC-LC where the browser has no AAC encoder', async () => {
    expect(aacFallbackRuns()).toBe(true)
    expect(await nativeAac(48000, 2)).toBe(false)
    await registerAacFallback({ wasm, native: false })
    const at192 = { numberOfChannels: 2, bitrate: 192000 }
    expect(await canEncodeAudio('aac', { sampleRate: 48000, ...at192 })).toBe(true)
    // rates the encoder does not take are left to the browser (and the callers resample)
    expect(await canEncodeAudio('aac', { sampleRate: 22050, ...at192 })).toBe(false)
    const frames = 48000 + 123
    const bytes = await writeM4a(frames, 48000)
    const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS })
    const track = (await input.getPrimaryAudioTrack())!
    expect(track.codec).toBe('aac')
    expect((await track.getDecoderConfig())?.codec).toBe('mp4a.40.2')
    expect(await track.getSampleRate()).toBe(48000)
    expect(await track.getNumberOfChannels()).toBe(2)
    // the edit list hides the 1,600 samples of priming: media time 1,600, the input's length
    const elst = box(bytes, 'elst')!
    expect(elst.getUint32(12)).toBe(1)
    const mvhdScale = box(bytes, 'mvhd')!.getUint32(20)
    expect(elst.getUint32(16) / mvhdScale).toBeCloseTo(frames / 48000, 3)
    expect(elst.getInt32(20)).toBe(1600)
    expect(await track.computeDuration()).toBeCloseTo(frames / 48000, 3)
    input.dispose()
  })

  it('is probed and registered at the bitrate the export writes', async () => {
    // a browser encoder that takes AAC at 96 kbit/s only
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: async (config: AudioEncoderConfig) => ({
        supported: config.codec === 'mp4a.40.2' && config.bitrate === 96000,
      }),
    })
    expect(await nativeAac(44100, 1, 96000)).toBe(true)
    expect(await nativeAac(44100, 1, 160000)).toBe(false)
    // 160 kbit/s is refused, so the bundled encoder takes it
    expect(await registerAacFallback({ wasm, bitrate: 160000 })).toBe(true)
    // 96 kbit/s stays the browser's: the bundled encoder never takes it over
    expect(await registerAacFallback({ wasm, bitrate: 96000 })).toBe(true)
    vi.unstubAllGlobals()
    const mono = { sampleRate: 44100, numberOfChannels: 1 }
    expect(await canEncodeAudio('aac', { ...mono, bitrate: 160000 })).toBe(true)
    // Node's Mediabunny has no AudioEncoder of its own: only the bundled one could answer
    expect(await canEncodeAudio('aac', { ...mono, bitrate: 96000 })).toBe(false)
  })

  it('audio that starts after zero keeps its 1,600 priming samples hidden', async () => {
    await registerAacFallback({ wasm, native: false })
    const frames = 24000
    const bytes = await writeM4a(frames, 48000, 4096, 1)
    // the priming is cut from the media's start and the sound plays from 1 s: silence before
    const elst = box(bytes, 'elst')!
    expect(elst.getUint32(12)).toBe(1)
    expect(elst.getInt32(20)).toBe(1600)
    const mvhdScale = box(bytes, 'mvhd')!.getUint32(20)
    expect(elst.getUint32(16) / mvhdScale).toBeCloseTo(1 + frames / 48000, 3)
    const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS })
    const track = (await input.getPrimaryAudioTrack())!
    // the media starts with the priming, which the edit list cuts, as for sound from zero
    expect(await track.getFirstTimestamp()).toBeCloseTo(-1600 / 48000, 6)
    expect(await track.computeDuration()).toBeCloseTo(1 + frames / 48000, 3)
    input.dispose()
  })

  it('audio that starts long after zero is preceded by at most a second of silence', async () => {
    // 30 s of lead is not encoded as silence (a cancel would wait for it): one second is, and
    // the priming before it decodes from silence; the sound still starts at 30 s
    await registerAacFallback({ wasm, native: false })
    const frames = 4800
    const bytes = await writeM4a(frames, 48000, 4096, 30)
    const { list } = await packets(bytes)
    expect(list.length).toBeLessThanOrEqual(Math.ceil((48000 + frames + 1600) / 1024) + 1)
    expect(list[0]!.timestamp).toBeCloseTo(29 - 1600 / 48000, 6)
    // the timeline: the first packet's start, then one second of silence and the priming
    const at = list[0]!.timestamp + (1600 + 48000) / 48000
    expect(at).toBeCloseTo(30, 6)
    const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS })
    const track = (await input.getPrimaryAudioTrack())!
    expect(await track.computeDuration()).toBeCloseTo(30 + frames / 48000, 2)
    input.dispose()
  })

  it('a cancelled MP4 frees the encoder', async () => {
    await registerAacFallback({ wasm, native: false, bitrate: 128000 })
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() })
    const source = new AudioSampleSource({
      codec: 'aac',
      quality: new Quality({ bitrate: 128000 }),
    })
    output.addAudioTrack(source)
    await output.start()
    const [left, right] = tone(8192, 44100)
    const sample = new AudioSample({
      data: interleave([left, right], 0, 8192),
      format: 'f32',
      numberOfChannels: 2,
      sampleRate: 44100,
      timestamp: 0,
    })
    await source.add(sample)
    sample.close()
    await output.cancel()
    expect(output.state).toBe('canceled')
  })
})

/** aac-worker.ts's message handler, which it adds once, when first imported */
let listener: ((event: MessageEvent) => void) | null = null

/**
 * a page: `document` and a Worker that runs aac-worker.ts on this thread, or fails to start;
 * `hold`: its answers wait until `release()`
 */
function page({ starts = true, hold = false } = {}) {
  const made: string[] = []
  const workers: {
    onmessage: ((event: MessageEvent) => void) | null
    terminated: boolean
  }[] = []
  const held: (() => void)[] = []
  let holding = hold
  vi.stubGlobal('document', {})
  // aac-worker.ts fetches the encoder by its URL, as in a browser
  vi.stubGlobal('fetch', async () => new Response(wasm))
  vi.stubGlobal('addEventListener', (_: string, f: (event: MessageEvent) => void) => {
    listener = f
  })
  vi.stubGlobal('postMessage', (data: unknown) => {
    const answer = () => workers.at(-1)?.onmessage?.({ data } as MessageEvent)
    if (holding) held.push(answer)
    else queueMicrotask(answer)
  })
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: ((event: MessageEvent) => void) | null = null
      onerror: ((event: { preventDefault(): void }) => void) | null = null
      terminated = false
      constructor(url: URL) {
        made.push(String(url))
        workers.push(this)
        if (!starts) queueMicrotask(() => this.onerror?.({ preventDefault() {} }))
      }
      postMessage(data: unknown) {
        if (!starts) return
        void import('../src/encoders/aac-worker').then(() => listener?.({ data } as MessageEvent))
      }
      terminate() {
        this.terminated = true
      }
    },
  )
  /** delivers the held answers, and those after them at once */
  const release = () => {
    holding = false
    for (const answer of held.splice(0)) answer()
  }
  return Object.assign(made, { workers, release, held })
}

describe('on a page', () => {
  it('the bundled encoder runs in its own Worker and writes the same packets', async () => {
    expect(await registerAacFallback({ wasm, native: false })).toBe(true)
    const inPlace = await writeM4a(48000 + 5, 48000, 1000)
    const made = page()
    const inWorker = await writeM4a(48000 + 5, 48000, 1000)
    expect(made).toHaveLength(1)
    expect(made[0]).toMatch(/\/aac-worker\.ts$/)
    // the packets, their times and the decoder configuration (the files' headers carry the
    // clock, which may tick between the two)
    expect(await packets(inWorker)).toEqual(await packets(inPlace))
  })

  it('cancelling while the Worker starts terminates it', async () => {
    await registerAacFallback({ wasm, native: false })
    const made = page({ hold: true })
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() })
    const source = new AudioSampleSource({
      codec: 'aac',
      quality: new Quality({ bitrate: 192000 }),
    })
    output.addAudioTrack(source)
    await output.start()
    const sample = new AudioSample({
      data: interleave(tone(4096, 48000), 0, 4096),
      format: 'f32',
      numberOfChannels: 2,
      sampleRate: 48000,
      timestamp: 0,
    })
    // the encoder waits for its Worker's `ready`
    const adding = source.add(sample).catch(() => {})
    await vi.waitFor(() => expect(made.held.length).toBeGreaterThan(0))
    await output.cancel()
    expect(output.state).toBe('canceled')
    expect(made.workers[0]!.terminated).toBe(true)
    // the late answer starts nothing and changes nothing
    made.release()
    await adding
    sample.close()
    expect(made.workers).toHaveLength(1)
    expect(made.workers[0]!.terminated).toBe(true)
  })

  it('a page whose Worker cannot start encodes in place', async () => {
    await registerAacFallback({ wasm, native: false })
    const made = page({ starts: false })
    const bytes = await writeM4a(4800, 48000)
    expect(made).toHaveLength(1)
    expect(new TextDecoder().decode(bytes.subarray(4, 8))).toBe('ftyp')
  })
})

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0

it.skipIf(!hasFfmpeg)('FFmpeg decodes the M4A to the input length and tone', async () => {
  await registerAacFallback({ wasm, native: false })
  const frames = 2 * 48000 + 777
  const bytes = await writeM4a(frames, 48000, 1000)
  const directory = mkdtempSync(join(tmpdir(), 'gladoffice-aac-'))
  try {
    const path = join(directory, 'tone.m4a')
    writeFileSync(path, bytes)
    const result = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-f', 'f32le', 'pipe:1'], {
      maxBuffer: 16 * 1024 * 1024,
    })
    expect(result.status, result.stderr?.toString()).toBe(0)
    const decoded = new Float32Array(Uint8Array.from(result.stdout).buffer)
    // FFmpeg applies the edit list's start (the priming is gone) but decodes the last access
    // unit whole; the edit list's length, which browsers apply, is checked above
    expect(decoded.length / 2).toBeGreaterThanOrEqual(frames)
    expect(decoded.length / 2).toBeLessThan(frames + 1024)
    // aligned to the input: the error is far below the tone (> 30 dB SNR) away from the edges
    const [left] = tone(frames, 48000)
    let signal = 0
    let noise = 0
    for (let i = 2048; i < frames - 2048; i++) {
      signal += left[i]! ** 2
      noise += (decoded[i * 2]! - left[i]!) ** 2
    }
    expect(10 * Math.log10(signal / noise)).toBeGreaterThan(30)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
