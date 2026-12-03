// SPDX-License-Identifier: Apache-2.0
/**
 * AAC where the browser cannot encode it (docs/spec/video.md, 4 › MP4 sound is AAC; owner
 * decision, 2026-12-02): the bundled fdk-aac-free encoder (`fdk-aac.ts`) registered with
 * Mediabunny as a custom audio encoder, so every MP4 and M4A Mediabunny writes in this
 * context (the video export, the Video viewer's Save As, Music's M4A) carries AAC. Mediabunny
 * prefers a registered encoder to the browser's, so it is registered only for the rates and
 * channel counts the browser's own `AudioEncoder` refuses. On a page the encoder runs in its
 * own Worker; in a Worker (the video export's, Music's encode Worker) and in Node it runs in
 * place. Loaded only on such a save (quality.md, Budgets: on use).
 */
import { CustomAudioEncoder, EncodedPacket, registerEncoder, type AudioSample } from 'mediabunny'
import { aacModule, createAacStream, unitSpan, type AacInfo, type AacSettings } from './fdk-aac'
import type { FromAacWorker, ToAacWorker } from './aac-worker'
import { AAC_BITRATE, AAC_MAX_CHANNELS, AAC_RATES, nativeAac } from './aac-choice'

/** the AAC configuration asked of the browser's encoder */
const AAC_CODEC = 'mp4a.40.2'

/** whether the bundled encoder can run here */
export const aacFallbackRuns = (): boolean => typeof WebAssembly !== 'undefined'

const key = (sampleRate: number, channels: number, bitrate: number | undefined) =>
  `${sampleRate}/${channels}/${bitrate ?? AAC_BITRATE}`
/**
 * the configurations (rate, channels, bitrate) the browser's encoder refused, which the
 * bundled one takes: a bitrate the browser takes stays the browser's
 */
const refused = new Set<string>()
let registered = false
let wasmBytes: BufferSource | undefined

/** what an encoder backend does with the access units it hears of */
type OnUnits = (units: Uint8Array[], ended: boolean) => void

interface Backend {
  info: AacInfo
  encode(pcm: Float32Array): Promise<void>
  flush(): Promise<void>
  close(): void
}

/** in this context: a Worker, Node */
async function inPlace(settings: AacSettings, onUnits: OnUnits): Promise<Backend> {
  const stream = await createAacStream(await aacModule(wasmBytes), settings)
  return {
    info: stream,
    encode: async (pcm) => onUnits(stream.encode(pcm), false),
    flush: async () => onUnits(stream.flush(), true),
    close: () => stream.close(),
  }
}

/** how many chunks may wait in the Worker before `encode` waits for it */
const IN_FLIGHT = 8

/**
 * in a Worker of its own, so the page stays responsive; `starting` hears how to stop the
 * Worker before it has answered (a cancel while it starts)
 */
function inWorker(
  settings: AacSettings,
  onUnits: OnUnits,
  onError: (e: Error) => void,
  starting: (stop: () => void) => void,
): Promise<Backend> {
  if (typeof Worker === 'undefined') return Promise.reject(new Error('no Worker'))
  const worker = new Worker(new URL('./aac-worker.ts', import.meta.url), { type: 'module' })
  let waiting = 0
  let failure: Error | null = null
  let drained: (() => void) | null = null
  let ready: { resolve(info: AacInfo): void; reject(e: Error): void } | null = null
  let ended: { resolve(): void; reject(e: Error): void } | null = null
  let opened = false
  const fail = (error: Error) => {
    failure ??= error
    drained?.()
    ready?.reject(error)
    ended?.reject(error)
    // before it opens, the caller hears it from the promise (and encodes in place instead)
    if (opened) onError(error)
  }
  worker.onmessage = (event: MessageEvent<FromAacWorker>) => {
    const answer = event.data
    if ('error' in answer) return fail(new Error(answer.error))
    if ('ready' in answer) {
      opened = true
      return ready?.resolve(answer.ready)
    }
    onUnits(answer.units, !!answer.end)
    if (answer.end) ended?.resolve()
    else waiting--
    if (waiting < IN_FLIGHT) drained?.()
  }
  worker.onerror = (event) => {
    event.preventDefault()
    fail(new Error('The AAC encoder failed.'))
  }
  const post = (message: ToAacWorker, transfer: Transferable[] = []) =>
    worker.postMessage(message, transfer)
  const info = new Promise<AacInfo>((resolve, reject) => (ready = { resolve, reject }))
  starting(() => {
    worker.terminate()
    fail(new Error('The AAC encoder was closed.'))
  })
  post({ open: settings })
  return info.then(
    (info) => ({
      info,
      encode: async (pcm) => {
        if (failure) throw failure
        waiting++
        post({ pcm }, [pcm.buffer])
        while (waiting >= IN_FLIGHT && !failure) await new Promise<void>((r) => (drained = r))
        drained = null
        if (failure) throw failure
      },
      flush: () => {
        if (failure) return Promise.reject(failure)
        const done = new Promise<void>((resolve, reject) => (ended = { resolve, reject }))
        post({ flush: true })
        return done
      },
      close: () => worker.terminate(),
    }),
    (error: unknown) => {
      worker.terminate()
      throw error
    },
  )
}

/** a page has a Worker for the encoder; a Worker and Node encode in place */
const onPage = () => typeof document !== 'undefined' && typeof Worker !== 'undefined'

class FdkAacEncoder extends CustomAudioEncoder {
  static override supports(codec: string, config: AudioEncoderConfig): boolean {
    return (
      codec === 'aac' &&
      config.numberOfChannels >= 1 &&
      config.numberOfChannels <= AAC_MAX_CHANNELS &&
      AAC_RATES.includes(config.sampleRate) &&
      refused.has(key(config.sampleRate, config.numberOfChannels, config.bitrate))
    )
  }

  private backend: Backend | null = null
  /** closed (a cancel), maybe while the backend was still starting */
  private closed = false
  /** stops a Worker that has not answered yet */
  private stopStarting: (() => void) | null = null
  /** access units handed on so far */
  private units = 0
  /** the first sample's timestamp, s */
  private origin: number | null = null
  /** samples per channel taken so far */
  private frames = 0

  async init() {
    if (this.closed) return
    const { sampleRate, numberOfChannels, bitrate } = this.config
    const settings: AacSettings = {
      sampleRate,
      channels: numberOfChannels,
      ...(bitrate ? { bitrate } : {}),
    }
    const onUnits: OnUnits = (units, ended) => this.emit(units, ended)
    // a page whose Worker cannot start (the CLI's headless page serves no Worker script)
    // encodes in place, as a Worker does
    const backend = onPage()
      ? await inWorker(
          settings,
          onUnits,
          (error) => this.onError(error),
          (stop) => (this.stopStarting = stop),
        ).catch(() => (this.closed ? null : inPlace(settings, onUnits)))
      : await inPlace(settings, onUnits)
    this.stopStarting = null
    // closed while it started: nothing is left running
    if (this.closed) backend?.close()
    else this.backend = backend
  }

  /**
   * Access unit k starts `delay` samples before its k·1,024th sample, so the first ones carry
   * the encoder's priming (a negative timestamp: Mediabunny writes the edit list that hides
   * it); after the flush the last ones are cut at the last real sample.
   */
  private emit(units: Uint8Array[], ended: boolean) {
    const { sampleRate, numberOfChannels } = this.config
    // nothing after a close
    if (!this.backend) return
    const { frameLength, delay, asc } = this.backend.info
    for (const unit of units) {
      const span = unitSpan(this.units, frameLength, delay, ended ? this.frames : undefined)
      const packet = new EncodedPacket(
        unit,
        'key',
        (this.origin ?? 0) + span.start / sampleRate,
        span.frames / sampleRate,
      )
      const first = this.units === 0
      this.onPacket(
        packet,
        first
          ? {
              decoderConfig: { codec: AAC_CODEC, sampleRate, numberOfChannels, description: asc },
            }
          : undefined,
      )
      this.units++
    }
  }

  async encode(sample: AudioSample) {
    const backend = this.backend
    if (!backend) return
    if (this.origin === null) {
      // sound that starts after zero is preceded by up to a second of silence: Mediabunny's
      // edit list can either delay the media or cut its start, not both, so the priming before
      // a late sound is either cut (a lead under a second, from zero) or decodes from that
      // silence, well before the sound's onset; a longer lead is never encoded whole, so a
      // cancel waits for at most a second (docs/spec/video.md, 4 › The bundled AAC encoder)
      const { sampleRate, numberOfChannels } = this.config
      const lead = Math.round(Math.min(Math.max(0, sample.timestamp), 1) * sampleRate)
      this.origin = sample.timestamp - lead / sampleRate
      this.frames += lead
      if (lead) await backend.encode(new Float32Array(lead * numberOfChannels))
    }
    const options = { format: 'f32', planeIndex: 0 } as const
    const pcm = new Float32Array(sample.allocationSize(options) / 4)
    sample.copyTo(pcm, options)
    this.frames += sample.numberOfFrames
    await backend.encode(pcm)
  }

  async flush() {
    await this.backend?.flush()
  }

  close() {
    this.closed = true
    this.stopStarting?.()
    this.backend?.close()
    this.backend = null
  }
}

/**
 * Registers the bundled encoder with this context's Mediabunny for the rates and channel
 * counts the browser's encoder refuses (none where it takes them all, as Chrome on Windows
 * and macOS and Safari do), once it has loaded. Afterwards Mediabunny's
 * `canEncodeAudio('aac', …)` answers for both. Resolves whether AAC can be written here: the
 * browser's encoder takes every configuration, or the bundled one loaded (not without
 * WebAssembly, nor offline before its file was ever fetched). `wasm`: the encoder's bytes
 * where its URL cannot be fetched (Node, the tests); `native: false` treats the browser's
 * encoder as absent (the tests); `bitrate`: the one the export writes, which the browser's
 * encoder is asked about (`AAC_BITRATE`, every AAC the app writes).
 */
export async function registerAacFallback(
  options: { wasm?: BufferSource; native?: boolean; bitrate?: number } = {},
): Promise<boolean> {
  if (options.wasm) wasmBytes = options.wasm
  const bitrate = options.bitrate ?? AAC_BITRATE
  const refuses: string[] = []
  for (const rate of AAC_RATES)
    for (let channels = 1; channels <= AAC_MAX_CHANNELS; channels++) {
      const k = key(rate, channels, bitrate)
      if (options.native === false || !(await nativeAac(rate, channels, bitrate))) refuses.push(k)
      // the browser's encoder takes it: it stays the browser's
      else refused.delete(k)
    }
  if (!refuses.length) return true
  if (!aacFallbackRuns()) return false
  try {
    await aacModule(wasmBytes)
  } catch {
    return false
  }
  for (const k of refuses) refused.add(k)
  if (!registered) registerEncoder(FdkAacEncoder)
  registered = true
  return true
}
