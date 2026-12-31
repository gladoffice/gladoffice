// SPDX-License-Identifier: Apache-2.0
/**
 * Dictation (docs/spec/stt.md, 9): the microphone's speech, cut at its pauses, as text. What is
 * heard is transcribed on this device and kept nowhere. Loaded on use.
 */
import { openMicrophone, releaseMicrophone } from '@gladoffice/platform/microphone'
import { untilAborted } from '@gladoffice/platform/worker-task'
import {
  SAMPLE_RATE,
  UNSPACED,
  type TranscribeOptions,
  type TranscribeRequest,
} from '@gladoffice/stt'
import { transcriber } from '@gladoffice/stt/client'

/** above it the microphone hears a voice, not a quiet room; Whisper's own detection decides later */
const VOICE = 0.01
const PAUSE = 700
/** Whisper reads at most 30 s at once: from the first on, the shortest quiet ends a take */
const LONG = 20_000
const LONGEST = 28_000
/** a take without a voice is thrown away after this long */
const SILENT_TAKE = 5_000
/** nobody speaks: the microphone does not stay open for a forgotten dictation */
const FORGOTTEN = 120_000

export interface DictateOptions {
  request: Omit<TranscribeRequest, 'audio'>
  /**
   * the share of the model's download done, 0 to 1; then null once the microphone listens, and
   * again if a `smaller` model has to go on for the one chosen
   */
  onProgress: (download: number | null, smaller: boolean) => void
  /** `spaced`: the language writes spaces between words */
  onText: (text: string, spaced: boolean) => void
  /** ends it; what was said until then still comes */
  signal: AbortSignal
  /** ends it, and what was said and is not text yet is thrown away */
  dropped: AbortSignal
}

/** resolves once the microphone is off and the last text is there */
export async function dictate(options: DictateOptions) {
  const { onText, dropped } = options
  let { request } = options
  let smaller = false
  const onProgress = (download: number | null) => options.onProgress(download, smaller)
  const transcribe = async (audio: Float32Array, how: TranscribeOptions) => {
    const transcript = await transcriber.transcribe({ ...request, audio }, how)
    if (transcript.instead) {
      request = { ...request, model: transcript.instead }
      smaller = true
    }
    return transcript
  }
  const signal = AbortSignal.any([options.signal, dropped])
  // a second of silence downloads and opens the model before the microphone opens
  const silence = new Float32Array(SAMPLE_RATE)
  try {
    await transcribe(silence, {
      signal,
      onProgress: (p) => {
        if (p.stage === 'download') onProgress(p.loaded / Math.max(p.total, 1))
      },
    })
  } catch (error) {
    if (signal.aborted) return
    throw error
  }
  const stop = new AbortController()
  let queue = Promise.resolve()
  const heard = (take: Promise<Blob>) => {
    queue = queue.then(async () => {
      const audio = await decode(await take)
      const { language, segments, instead } = await transcribe(audio, { signal: dropped })
      if (instead) onProgress(null)
      const spaced = !UNSPACED.has(language)
      const text = segments.map((s) => s.text.trim()).join(spaced ? ' ' : '')
      if (text) onText(text, spaced)
    })
    queue.catch(() => stop.abort())
  }
  await listen(AbortSignal.any([signal, stop.signal]), () => onProgress(null), heard)
  await queue.catch((error) => {
    if (!dropped.aborted) throw error
  })
}

async function decode(take: Blob): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE)
  const buffer = await context.decodeAudioData(await take.arrayBuffer())
  // a copy: the worker takes the buffer over
  return buffer.getChannelData(0).slice()
}

async function listen(
  signal: AbortSignal,
  onOpen: () => void,
  heard: (take: Promise<Blob>) => void,
) {
  const stream = await openMicrophone({
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  })
  let context: AudioContext | undefined
  try {
    context = new AudioContext()
    await untilAborted(context.resume(), signal)
    const analyser = context.createAnalyser()
    // 0.17 s at 48 kHz: more than passes between two looks
    analyser.fftSize = 8192
    context.createMediaStreamSource(stream).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    const loud = () => {
      analyser.getFloatTimeDomainData(samples)
      return Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length) > VOICE
    }
    onOpen()
    let take = record(stream)
    let spoken = 0
    let lastVoice = performance.now()
    while (!signal.aborted && stream.active) {
      await pause(100, signal)
      const now = performance.now()
      if (loud()) spoken = lastVoice = now
      if (now - lastVoice > FORGOTTEN) break
      const length = now - take.start
      const quiet = length > LONG ? 0 : PAUSE
      const over = spoken ? now - spoken > quiet || length > LONGEST : length > SILENT_TAKE
      if (!over || signal.aborted) continue
      const ended = take
      // the next take starts before this one ends, so no sound falls between them
      take = record(stream)
      const blob = ended.stop()
      if (spoken) heard(blob)
      spoken = 0
    }
    const last = take.stop()
    if (spoken) heard(last)
    await last
  } catch (error) {
    if (!signal.aborted) throw error
  } finally {
    releaseMicrophone(stream)
    void context?.close()
  }
}

function record(stream: MediaStream) {
  const recorder = new MediaRecorder(stream)
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => void chunks.push(event.data)
  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }))
  })
  recorder.start()
  return {
    start: performance.now(),
    stop() {
      // a microphone that disappeared has stopped it already
      if (recorder.state !== 'inactive') recorder.stop()
      return done
    },
  }
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const end = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', end)
      resolve()
    }
    const timer = setTimeout(end, ms)
    signal.addEventListener('abort', end)
  })
