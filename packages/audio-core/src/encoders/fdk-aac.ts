// SPDX-License-Identifier: Apache-2.0
/**
 * The bundled AAC-LC encoder (docs/spec/video.md, 4 › MP4 sound is AAC): fdk-aac-free 2.0.3,
 * unmodified, with our C interface, built by tools/aac-wasm into `fdk_aac.wasm`. Used only
 * where the browser's own encoder cannot write AAC (`aac-fallback.ts`). No Emscripten runtime:
 * the module imports a few WASI calls the encoder never makes while encoding.
 */
import { AAC_BITRATE } from './aac-choice'

type FdkExports = {
  memory: WebAssembly.Memory
  _initialize(): void
  glad_aac_open(sampleRate: number, channels: number, bitrate: number, afterburner: number): number
  glad_aac_frame_length(): number
  glad_aac_delay(): number
  glad_aac_asc_ptr(): number
  glad_aac_asc_size(): number
  glad_aac_in_ptr(): number
  glad_aac_out_ptr(): number
  glad_aac_encode(frames: number): number
  glad_aac_close(): void
}

/** the rates and channel counts the encoder is used for (others are resampled or mixed first) */
export const AAC_RATES: readonly number[] = [44100, 48000]
export const AAC_MAX_CHANNELS = 2

const wasi = {
  clock_time_get: () => 0,
  fd_close: () => 0,
  // EBADF: no preopened folders
  fd_prestat_get: () => 8,
  fd_prestat_dir_name: () => 8,
  fd_seek: () => 0,
  fd_write: () => 0,
  proc_exit: (code: number) => {
    throw new Error(`The AAC encoder stopped (${code}).`)
  },
}

let compiled: Promise<WebAssembly.Module> | null = null

/**
 * The compiled encoder, once per context. `wasm`: its bytes where a module URL cannot be
 * fetched (Node, the tests); else it is fetched from beside this file on first use.
 */
export function aacModule(wasm?: BufferSource): Promise<WebAssembly.Module> {
  if (wasm) return WebAssembly.compile(wasm)
  compiled ??= (async () => {
    const response = await fetch(new URL('./fdk_aac.wasm', import.meta.url))
    if (!response.ok) throw new Error('Could not load the AAC encoder.')
    return WebAssembly.compile(await response.arrayBuffer())
  })()
  compiled.catch(() => (compiled = null))
  return compiled
}

export interface AacSettings {
  sampleRate: number
  channels: number
  /** bit/s, constant */
  bitrate?: number
}

/** a stream's constants */
export interface AacInfo {
  /** samples per channel in each access unit (1,024) */
  readonly frameLength: number
  /** the encoder's priming: samples of each channel before the first input sample */
  readonly delay: number
  /** the AudioSpecificConfig, the MP4's decoder description */
  readonly asc: Uint8Array
}

/** one encoder: interleaved PCM in, AAC access units (raw, as an MP4 holds them) out */
export interface AacStream extends AacInfo {
  /** takes interleaved Float32 PCM in [-1, 1]; returns the access units ready so far */
  encode(pcm: Float32Array): Uint8Array[]
  /** encodes what is left and the encoder's tail, returns the last units and frees the encoder */
  flush(): Uint8Array[]
  /** frees the encoder without flushing */
  close(): void
}

/** a new encoder on `module` (each its own instance: the C side keeps one encoder) */
export async function createAacStream(
  module: WebAssembly.Module,
  // the bitrate when none is asked: the app's
  { sampleRate, channels, bitrate = AAC_BITRATE }: AacSettings,
): Promise<AacStream> {
  const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi })
  const x = instance.exports as unknown as FdkExports
  x._initialize()
  // the afterburner is always on: 7 to 14 dB less noise below 2 kHz for 2.5 times the time
  const failed = x.glad_aac_open(sampleRate, channels, bitrate, 1)
  if (failed)
    throw new Error(`The AAC encoder refused ${sampleRate} Hz, ${channels} channels (${failed}).`)
  const frameLength = x.glad_aac_frame_length()
  const bytes = () => new Uint8Array(x.memory.buffer)
  const ascAt = x.glad_aac_asc_ptr()
  const asc = bytes().slice(ascAt, ascAt + x.glad_aac_asc_size())
  const inAt = x.glad_aac_in_ptr()
  const outAt = x.glad_aac_out_ptr()
  const pending = new Float32Array(frameLength * channels)
  let fill = 0
  let open = true
  const out: Uint8Array[] = []
  const step = (frames: number) => {
    if (frames)
      new Float32Array(x.memory.buffer, inAt, frameLength * channels).set(
        pending.subarray(0, frames * channels),
      )
    const n = x.glad_aac_encode(frames)
    if (n === -2) throw new Error('The AAC encoder failed.')
    if (n > 0) out.push(bytes().slice(outAt, outAt + n))
    return n
  }
  const close = () => {
    if (open) x.glad_aac_close()
    open = false
  }
  return {
    frameLength,
    delay: x.glad_aac_delay(),
    asc,
    encode(pcm) {
      let i = 0
      while (i < pcm.length) {
        const take = Math.min(pcm.length - i, pending.length - fill)
        pending.set(pcm.subarray(i, i + take), fill)
        fill += take
        i += take
        if (fill === pending.length) {
          step(frameLength)
          fill = 0
        }
      }
      return out.splice(0)
    },
    flush() {
      if (fill) step(fill / channels)
      fill = 0
      // the tail: a few more units, then the end
      for (let guard = 0; guard < 64; guard++) if (step(0) === -1) break
      close()
      return out.splice(0)
    },
    close,
  }
}

/**
 * Where access unit `k` of a stream starts, in samples from the first input sample, and how
 * many of its samples are heard: the first units hold the encoder's priming (negative start,
 * hidden by the MP4's edit list) and the last ones are cut at the input's end (`total`
 * samples, known once the input has ended).
 */
export function unitSpan(
  k: number,
  frameLength: number,
  delay: number,
  total?: number,
): { start: number; frames: number } {
  const start = k * frameLength - delay
  const frames =
    total === undefined ? frameLength : Math.max(0, Math.min(frameLength, total - start))
  return { start, frames }
}

/** planar channels as one interleaved buffer, `from` to `to` (frames) */
export function interleave(
  channels: readonly Float32Array[],
  from: number,
  to: number,
): Float32Array {
  const count = channels.length
  const out = new Float32Array((to - from) * count)
  for (let c = 0; c < count; c++) {
    const channel = channels[c]!
    for (let i = from, j = c; i < to; i++, j += count) out[j] = channel[i] ?? 0
  }
  return out
}

/** a whole sound at once (the Audio editor's M4A): its access units with what the MP4 needs */
export async function encodeAacPcm(
  channels: readonly Float32Array[],
  sampleRate: number,
  {
    bitrate,
    progress,
    wasm,
  }: { bitrate?: number; progress?: (share: number) => void; wasm?: BufferSource } = {},
): Promise<{ packets: Uint8Array[]; asc: Uint8Array; delay: number; frameLength: number }> {
  const stream = await createAacStream(await aacModule(wasm), {
    sampleRate,
    channels: channels.length,
    ...(bitrate ? { bitrate } : {}),
  })
  try {
    const length = channels[0]?.length ?? 0
    const packets: Uint8Array[] = []
    // about a second at a time, so `progress` is heard (and a cancel noticed) as it goes
    const chunk = 48 * stream.frameLength
    for (let from = 0; from < length; from += chunk) {
      const to = Math.min(length, from + chunk)
      packets.push(...stream.encode(interleave(channels, from, to)))
      progress?.(to / length)
    }
    packets.push(...stream.flush())
    return { packets, asc: stream.asc, delay: stream.delay, frameLength: stream.frameLength }
  } finally {
    stream.close()
  }
}
