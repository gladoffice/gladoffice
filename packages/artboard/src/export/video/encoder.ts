// SPDX-License-Identifier: Apache-2.0
// gifenc has no types of its own: every package that compiles this file needs them
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./gifenc.d.ts" />
// How a video export encodes its frames (docs/spec/editors.md, Video and animated GIF
// export): the browser's own WebCodecs encoders through Mediabunny (MPL-2.0, unmodified)
// into MP4 or WebM, else the browser's MediaRecorder in real time, and GIFs with gifenc
// (MIT). The one bundled encoder is AAC-LC (fdk-aac-free), for MP4 sound where the browser
// has no AAC encoder; it and Mediabunny are loaded only when a video is written.
import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { aacWritable, nativeAac } from '@gladoffice/audio-core/encoders/aac-choice'

import { RATE, mixWindow, type AudioJob } from './audio-mix'
import type { VideoQuality } from '@gladoffice/platform/export-settings'
import { BT709_LIMITED, rgbaToI420 } from './i420'
import { unstampMp4 } from '@gladoffice/audio-core/encoders/mp4-times'
import type { VideoTags } from './tags'
// a type alone: the desktop app's OpenH264 (openh264.ts, `@gladoffice/artboard/video-openh264`)
// talks to the app, so it stays out of this environment-free module (architecture.md,
// Environment-free core packages)
import type { OpenH264Env } from './openh264'

/**
 * The content hint the export that chose OpenH264 asks Mediabunny with. Only a config
 * carrying it is this encoder's: another export's capability probe (which Mediabunny
 * caches) never sees it, so a probe made while an export runs is not answered by it.
 */
export const OPENH264_HINT = 'gladoffice-openh264'

export type Container = 'mp4' | 'webm'
export type VideoCodecId = 'avc' | 'vp9' | 'av1' | 'vp8'
export type AudioCodecId = 'aac' | 'opus'

export type EncoderChoice =
  | {
      kind: 'webcodecs'
      container: Container
      codec: VideoCodecId
      fallback: boolean
      /** H.264 by the desktop app's OpenH264 from Cisco, through Mediabunny (openh264.ts) */
      openh264?: true
    }
  | { kind: 'recorder'; container: Container; mime: string; fallback: boolean }
  | { kind: 'gif' }

/** what the browser can do (probed by `browserEncoders`, given by the tests) */
export interface EncoderEnv {
  /** WebCodecs' VideoEncoder exists */
  webcodecs: boolean
  /** VideoEncoder.isConfigSupported accepts the codec at the export's size and rate */
  canEncode(codec: VideoCodecId): Promise<boolean>
  /** the same at 1280 × 720 and 30 fps: whether a refusal is the size's or the codec's */
  canEncodeAt720?(codec: VideoCodecId): Promise<boolean>
  /** MediaRecorder.isTypeSupported; absent without MediaRecorder */
  recorder?: (mime: string) => boolean
  /**
   * AudioEncoder.isConfigSupported accepts the codec at 48 kHz stereo, or the codec is AAC and
   * the bundled encoder runs; absent with neither AudioEncoder nor WebAssembly
   */
  canEncodeAudio?(codec: AudioCodecId): Promise<boolean>
  /** the Linux desktop app's OpenH264 from Cisco (openh264.ts); absent elsewhere */
  openh264?: OpenH264Env
}

/** the codecs each container is written with, best first */
const CODECS: Record<Container, VideoCodecId[]> = {
  mp4: ['avc'],
  webm: ['vp9', 'av1', 'vp8'],
}

const RECORDER_TYPES: Record<Container, string[]> = {
  mp4: ['video/mp4;codecs=avc1', 'video/mp4'],
  webm: ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'],
}

/**
 * The encoder for an export: the wanted container's codecs with WebCodecs, then the other
 * container's (`fallback`: the notice says so), then MediaRecorder in the same order;
 * null when the browser can do none of them. A GIF is always gifenc. An MP4 that WebCodecs
 * cannot write in H.264 takes the desktop app's OpenH264 before falling back to WebM
 * (docs/spec/desktop.md, OpenH264 from Cisco).
 */
export async function chooseEncoder(
  want: Container | 'gif',
  env: EncoderEnv,
): Promise<EncoderChoice | null> {
  if (want === 'gif') return { kind: 'gif' }
  const order: Container[] = want === 'mp4' ? ['mp4', 'webm'] : ['webm', 'mp4']
  // OpenH264 needs no VideoEncoder: the frames reach it as I420 bytes
  if (env.webcodecs || env.openh264)
    for (const container of order) {
      if (env.webcodecs)
        for (const codec of CODECS[container])
          if (await env.canEncode(codec).catch(() => false))
            return { kind: 'webcodecs', container, codec, fallback: container !== want }
      if (want === 'mp4' && container === 'mp4' && (await env.openh264?.ready()))
        return { kind: 'webcodecs', container, codec: 'avc', fallback: false, openh264: true }
    }
  if (env.recorder)
    for (const container of order)
      for (const mime of RECORDER_TYPES[container])
        if (env.recorder(mime))
          return { kind: 'recorder', container, mime, fallback: container !== want }
  return null
}

/**
 * Whether an MP4 that fell back to WebM lacks an H.264 encoder at all (the `no-h264` note,
 * which the Linux desktop app's install advice follows), not only one for the export's size
 * or frame rate: asked again at 1280 × 720, 30 fps.
 */
export async function noH264Encoder(env: EncoderEnv): Promise<boolean> {
  return !(await (env.canEncodeAt720?.('avc') ?? Promise.resolve(false)).catch(() => false))
}

/**
 * Why an MP4 asked for (`want`) was written as WebM by `choice`: `mp4-size` when H.264
 * encodes at 720p30, so only this size or frame rate is refused (either route: WebCodecs'
 * WebM or MediaRecorder's); `no-h264` when WebCodecs has no H.264 encoder at all (the Linux
 * desktop app's advice); null otherwise (no fallback, or MediaRecorder where other causes
 * are possible).
 */
export async function mp4FallbackNote(
  want: Container | 'gif',
  choice: EncoderChoice,
  env: EncoderEnv,
): Promise<'mp4-size' | 'no-h264' | null> {
  if (want !== 'mp4' || choice.kind === 'gif' || !choice.fallback) return null
  if (!(await noH264Encoder(env))) return 'mp4-size'
  return choice.kind === 'webcodecs' ? 'no-h264' : null
}

/**
 * The sound of a video in `container` (docs/spec/video.md, 4): AAC in MP4 when the browser
 * encodes it, else Opus (MP4 or WebM); null when it can encode neither.
 */
export async function chooseAudioCodec(
  container: Container,
  env: Pick<EncoderEnv, 'canEncodeAudio'>,
): Promise<AudioCodecId | null> {
  const order: AudioCodecId[] = container === 'mp4' ? ['aac', 'opus'] : ['opus']
  if (env.canEncodeAudio)
    for (const codec of order) if (await env.canEncodeAudio(codec).catch(() => false)) return codec
  return null
}

/**
 * Readies the chosen sound codec in the context that encodes (webCodecsSink's, often the
 * export's Worker, whose Mediabunny is its own): AAC the browser's encoder refuses there is
 * the bundled encoder's, loaded and registered only then (docs/spec/video.md, 4). Resolves the
 * codec the sound is written in there: AAC that cannot be written there (its code not
 * loadable offline) is Opus where that context encodes Opus, else there is no sound; Opus
 * that context does not encode is no sound too, never a failed export.
 */
export async function readySoundCodec(codec: AudioCodecId): Promise<AudioCodecId | null> {
  if (
    codec === 'aac' &&
    (await aacWritable(
      () => nativeAac(RATE, 2),
      () => import('@gladoffice/audio-core/encoders/aac-fallback'),
    ))
  )
    return 'aac'
  // Opus (chosen, or in AAC's place) only where this context encodes it
  if (typeof AudioEncoder === 'undefined') return null
  const opus = await AudioEncoder.isConfigSupported({
    codec: 'opus',
    sampleRate: RATE,
    numberOfChannels: 2,
  }).then(
    (support) => support.supported === true,
    () => false,
  )
  return opus ? 'opus' : null
}

/**
 * What the notice says of a document with sound written by `choice` with `audio`: an
 * animated GIF has none (`gif-no-sound`), and MediaRecorder or a browser without an audio
 * codec writes the video without it (`no-sound`); null when the sound is in the video.
 */
export function soundNote(
  choice: EncoderChoice,
  audio: AudioCodecId | null,
): 'no-sound' | 'gif-no-sound' | null {
  if (choice.kind === 'gif') return 'gif-no-sound'
  return choice.kind === 'webcodecs' && audio ? null : 'no-sound'
}

/**
 * Linux WebKit browsers (WebKitGTK, WPE) start their media stack on its first use and until
 * then answer no to every `VideoEncoder.isConfigSupported`; asking a media element what it
 * plays starts it, with no file and no request
 */
function wakeMediaStack() {
  if (typeof document !== 'undefined') document.createElement('video').canPlayType('video/mp4')
}

/** what this browser can encode at `width` × `height` and `fps` */
export async function browserEncoders(
  width: number,
  height: number,
  fps: number,
): Promise<EncoderEnv> {
  const webcodecs = typeof VideoEncoder !== 'undefined'
  const recorder =
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype
      ? (mime: string) => MediaRecorder.isTypeSupported(mime)
      : undefined
  const audioEncoder = typeof AudioEncoder !== 'undefined'
  // the bundled AAC encoder needs only WebAssembly (docs/spec/video.md, 4)
  const bundledAac = typeof WebAssembly !== 'undefined'
  return {
    webcodecs,
    canEncode: async (codec) => {
      if (!webcodecs) return false
      wakeMediaStack()
      const { canEncodeVideo, QUALITY_HIGH } = await import('./media')
      return canEncodeVideo(codec, { width, height, bitrate: QUALITY_HIGH, frameRate: fps })
    },
    canEncodeAt720: async (codec) => {
      if (!webcodecs) return false
      const { canEncodeVideo, QUALITY_HIGH } = await import('./media')
      return canEncodeVideo(codec, {
        width: 1280,
        height: 720,
        bitrate: QUALITY_HIGH,
        frameRate: 30,
      })
    },
    ...(recorder ? { recorder } : {}),
    ...(audioEncoder || bundledAac
      ? {
          canEncodeAudio: async (codec: AudioCodecId) => {
            const native = async () => {
              if (!audioEncoder) return false
              wakeMediaStack()
              const { canEncodeAudio, QUALITY_HIGH } = await import('./media')
              return canEncodeAudio(codec, {
                numberOfChannels: 2,
                sampleRate: RATE,
                quality: QUALITY_HIGH,
              })
            }
            // AAC from the bundled encoder where the browser has none (webCodecsSink), once
            // it loads: offline before it was ever fetched the sound is Opus
            if (codec !== 'aac' || !bundledAac) return native()
            return aacWritable(native, () => import('@gladoffice/audio-core/encoders/aac-fallback'))
          },
        }
      : {}),
  }
}

/** the frames of an export, one at a time, and the file they make */
export interface FrameSink {
  /** frame `n` is on the canvas: encode it (resolves when the encoder takes more) */
  add(n: number): Promise<void>
  finish(): Promise<{ blob: Blob; ext: string }>
  cancel(): Promise<void>
}

/**
 * The video track's encoding options; an export that chose OpenH264 carries its hint, so
 * only that export's samples reach the app's encoder (openh264.ts, OPENH264_HINT).
 */
export function videoSourceOptions<Q>(
  choice: Extract<EncoderChoice, { kind: 'webcodecs' }>,
  bitrate: Q,
) {
  return {
    codec: choice.codec,
    bitrate,
    // a key frame a second: players seek quickly, the file grows a little
    keyFrameInterval: 1,
    latencyMode: 'quality' as const,
    ...(choice.openh264 ? { contentHint: OPENH264_HINT } : {}),
  }
}

/**
 * The mix's frames [`from`, `to`) as [start, length] pieces of one codec frame each (AAC
 * 1,024, Opus 960): WebKitGTK stamps every encoded packet with the time of the sample it
 * came from, so a longer sample gives packets with equal times, which an MP4 cannot hold
 * (docs/spec/video.md, 4, MP4 sound is AAC).
 */
export function soundChunks(codec: AudioCodecId, from: number, to: number): [number, number][] {
  const frame = codec === 'aac' ? 1024 : 960
  const chunks: [number, number][] = []
  // pieces end on the codec's frame grid, so a short one never shifts those after it
  for (let at = from; at < to;) {
    const next = Math.min(to, (Math.floor(at / frame) + 1) * frame)
    chunks.push([at, next - at])
    at = next
  }
  return chunks
}

/**
 * WebCodecs through Mediabunny: frames from `canvas` at `fps` into MP4 or WebM, and with
 * `audio` its mix as the sound track, handed over a second ahead of the frames so the
 * two tracks interleave; an MP4 carries `tags`, the document's Info (tags.ts).
 */
export async function webCodecsSink(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  choice: Extract<EncoderChoice, { kind: 'webcodecs' }>,
  fps: number,
  audio?: AudioJob,
  quality: VideoQuality = 'high',
  tags?: VideoTags,
  /** hears a notice the sink adds (`opus-sound`, `no-sound`: AAC not writable here) */
  onNote?: (note: string) => void,
): Promise<FrameSink> {
  const {
    AudioSample,
    AudioSampleSource,
    BufferTarget,
    Mp4OutputFormat,
    Output,
    QUALITY_HIGH,
    QUALITY_MEDIUM,
    QUALITY_VERY_HIGH,
    VideoSample,
    VideoSampleSource,
    WebMOutputFormat,
  } = await import('./media')
  const bitrate = { medium: QUALITY_MEDIUM, high: QUALITY_HIGH, 'very-high': QUALITY_VERY_HIGH }[
    quality
  ]
  const format =
    choice.container === 'mp4'
      ? new Mp4OutputFormat({ fastStart: 'in-memory' })
      : new WebMOutputFormat()
  const target = new BufferTarget()
  const output = new Output({ format, target })
  if (tags && choice.container === 'mp4') output.setMetadataTags(tags)
  // the canvas's full-range sRGB pixels handed over as limited-range BT.709 I420, so the
  // file is yuv420p as every player expects, not the yuvj420p Chrome writes from a canvas
  // (docs/spec/video.md, 4, Colour of the MP4)
  const pixels = (canvas as OffscreenCanvas).getContext('2d') as OffscreenCanvasRenderingContext2D
  const source = new VideoSampleSource(videoSourceOptions(choice, bitrate))
  output.addVideoTrack(source, { frameRate: fps })
  // the codec this context writes the sound in, which says so when it is not the page's choice
  const codec = audio ? await readySoundCodec(audio.codec) : null
  // (AAC, an MP4's, becomes Opus or no sound; Opus becomes no sound)
  if (audio && codec !== audio.codec) onNote?.(codec ? 'opus-sound' : 'no-sound')
  const sound = audio && codec ? new AudioSampleSource({ codec, quality: QUALITY_HIGH }) : null
  if (sound) output.addAudioTrack(sound)
  const sources = new Map(audio?.sources)
  /** frames of the mix handed over */
  let sent = 0
  /** the mix up to frame `until` (at most its end), one codec frame at a time */
  const feed = async (until: number) => {
    if (!sound || !audio || !codec) return
    for (const [, n] of soundChunks(codec, sent, Math.min(until, audio.frames))) {
      const [left, right] = mixWindow(
        audio.sounds,
        sources,
        sent,
        n,
        audio.frames,
        audio.ceiling,
        true,
        audio.envelope,
      )
      const data = new Float32Array(2 * n)
      data.set(left)
      data.set(right, n)
      const sample = new AudioSample({
        data,
        format: 'f32-planar',
        numberOfChannels: 2,
        sampleRate: RATE,
        timestamp: sent / RATE,
      })
      await sound.add(sample)
      sample.close()
      sent += n
    }
  }
  await output.start()
  return {
    add: async (n) => {
      const { width, height } = canvas
      const planes = rgbaToI420(pixels.getImageData(0, 0, width, height).data, width, height)
      const sample = new VideoSample(planes, {
        format: 'I420',
        codedWidth: width,
        codedHeight: height,
        timestamp: n / fps,
        duration: 1 / fps,
        colorSpace: BT709_LIMITED,
      })
      try {
        await source.add(sample)
      } finally {
        sample.close()
      }
      const due = Math.round(((n + 1) * RATE) / fps)
      if (due > sent) await feed(due + RATE)
    },
    finish: async () => {
      await feed(Infinity)
      await output.finalize()
      // no export time in the file (docs/spec/video.md, 4, No export time in the MP4)
      const bytes = new Uint8Array(target.buffer!)
      if (choice.container === 'mp4') unstampMp4(bytes)
      return {
        blob: new Blob([bytes], { type: format.mimeType }),
        ext: format.fileExtension.replace(/^\./, ''),
      }
    },
    cancel: async () => {
      if (output.state !== 'canceled' && output.state !== 'finalized') await output.cancel()
    },
  }
}

/**
 * MediaRecorder: the canvas's frames recorded in real time (a browser without WebCodecs),
 * each frame handed over at its own moment on the wall clock.
 */
export function recorderSink(
  canvas: HTMLCanvasElement,
  choice: Extract<EncoderChoice, { kind: 'recorder' }>,
  fps: number,
): FrameSink {
  const stream = canvas.captureStream(0)
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined
  const recorder = new MediaRecorder(stream, { mimeType: choice.mime })
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
  let origin = 0
  let last = 0
  const until = (ms: number) =>
    new Promise<void>((resolve) =>
      setTimeout(resolve, Math.max(0, origin + ms - performance.now())),
    )
  const end = () => {
    if (recorder.state !== 'inactive') recorder.stop()
    for (const t of stream.getTracks()) t.stop()
  }
  return {
    add: async (n) => {
      if (n === 0) {
        recorder.start()
        origin = performance.now()
      } else await until((n * 1000) / fps)
      track?.requestFrame()
      last = n
    },
    finish: async () => {
      // the last frame lasts one frame too
      await until(((last + 1) * 1000) / fps)
      end()
      await stopped
      const type = choice.mime.split(';')[0]
      let blob = new Blob(chunks, { type })
      // Chromium's recorder stamps the clock too (video.md, 4, No export time in the MP4)
      if (choice.container === 'mp4')
        blob = new Blob([unstampMp4(new Uint8Array(await blob.arrayBuffer()))], { type })
      return {
        blob,
        ext: choice.container,
      }
    },
    cancel: async () => end(),
  }
}

/** centiseconds from the start to frame `n` at `fps` (GIF delays are whole cs) */
const cs = (n: number, fps: number) => Math.round((n * 100) / fps)

/**
 * An animated GIF from RGBA frames at `fps`: each frame quantised to its own palette of
 * up to 256 colours, identical frames merged into one longer frame, looping forever.
 */
export function gifWriter(width: number, height: number, fps: number, loop = true) {
  const gif = GIFEncoder()
  let held: { rgba: Uint8ClampedArray; from: number } | null = null
  let n = 0
  const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
    if (a.length !== b.length) return false
    const x = new Uint32Array(a.buffer, a.byteOffset, a.length >> 2)
    const y = new Uint32Array(b.buffer, b.byteOffset, b.length >> 2)
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
    return true
  }
  const flush = (to: number) => {
    if (!held) return
    const palette = quantize(held.rgba, 256, { format: 'rgb565' })
    const index = applyPalette(held.rgba, palette, 'rgb565')
    gif.writeFrame(index, width, height, {
      palette,
      delay: (cs(to, fps) - cs(held.from, fps)) * 10,
      // gifenc: 0 repeats forever, -1 writes no loop block (plays once)
      repeat: loop ? 0 : -1,
    })
  }
  return {
    /** the next frame's pixels (kept until a different frame arrives) */
    add(rgba: Uint8ClampedArray) {
      if (!held || !same(held.rgba, rgba)) {
        flush(n)
        held = { rgba: rgba.slice(), from: n }
      }
      n++
    },
    finish(): Uint8Array {
      flush(n)
      gif.finish()
      return gif.bytes()
    },
  }
}

/** a GIF from the frames on `canvas`; `loop` false plays it once */
export function gifSink(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  fps: number,
  loop = true,
): FrameSink {
  const writer = gifWriter(canvas.width, canvas.height, fps, loop)
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  return {
    add: async () => writer.add(ctx.getImageData(0, 0, canvas.width, canvas.height).data),
    finish: async () => ({
      blob: new Blob([writer.finish().slice()], { type: 'image/gif' }),
      ext: 'gif',
    }),
    cancel: async () => undefined,
  }
}
