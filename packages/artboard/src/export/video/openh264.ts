// SPDX-License-Identifier: Apache-2.0
// OpenH264 from Cisco in the video export (docs/spec/desktop.md, OpenH264 from Cisco): in
// the Linux desktop app, with the user's switch on, an MP4 that WebCodecs cannot write in
// H.264 is encoded by the app's native OpenH264 through a Mediabunny custom encoder. The
// export keeps its pipeline: the frames reach Mediabunny as I420 samples, the encoder sends
// each one to the app and hands back the Annex B access unit; Mediabunny writes the avcC box
// from the first key frame. Runs on the page: a worker has no IPC.
import {
  desktopOpenH264,
  type DesktopOpenH264,
  type OpenH264Status,
} from '@gladoffice/platform/desktop-openh264'
import { untilAborted } from '@gladoffice/platform/worker-task'
import type { CustomVideoEncoder, EncodedPacket } from 'mediabunny'
import { BT709_LIMITED } from './i420'
import type { EncoderChoice } from './encoder'

export type OpenH264State = 'off' | 'failed' | 'ready' | 'unknown'

/** the export's view of the switch; absent where it is not offered */
export interface OpenH264Env {
  /** on and loaded; downloads the pinned file first when the switch is on but the file is not (an app update) */
  ready(): Promise<boolean>
  /** after `ready`: off (offered, switched off), failed (on, not downloaded or loaded), ready */
  state(): OpenH264State
}

/**
 * The switch as the export sees it; undefined outside the desktop app. With `signal`, a
 * Cancel stops waiting for a download from Cisco at once.
 */
export function openH264Env(
  host: DesktopOpenH264 | null = desktopOpenH264(),
  signal?: AbortSignal,
): OpenH264Env | undefined {
  if (!host) return undefined
  let status: OpenH264Status | null = null
  let asked: Promise<boolean> | null = null
  return {
    ready: () =>
      untilAborted(
        (asked ??= (async () => {
          let s = await host.status()
          // a refresh, never `enable`: an export cannot give consent back
          if (s.available && s.on && !s.ready && !s.error) s = await host.refresh()
          status = s
          return s.ready
        })().catch(() => false)),
        signal,
      ),
    state: () =>
      !status?.available ? 'unknown' : !status.on ? 'off' : status.ready ? 'ready' : 'failed',
  }
}

/** the largest side the app's encoder takes (src-tauri/src/openh264/ffi.rs, MAX_SIDE) */
const MAX_SIDE = 4096
/** OpenH264 2.7.0's limits: the smallest side, and the macroblocks (16 × 16) of a frame */
const MIN_SIDE = 16
const MAX_MACROBLOCKS = 36_864

/**
 * Whether the app's OpenH264 encodes this size: even sides from 16 to 4096 px and at most
 * 36,864 macroblocks (4096 × 2304, 3840 × 2160 fit; 4096 × 4096 does not).
 */
export function openH264Fits(width: number, height: number): boolean {
  const sides = [width, height].every(
    (side) => side >= MIN_SIDE && side <= MAX_SIDE && side % 2 === 0,
  )
  return sides && Math.ceil(width / 16) * Math.ceil(height / 16) <= MAX_MACROBLOCKS
}

/**
 * The content hint the export that chose OpenH264 asks Mediabunny with. Only a config
 * carrying it is this encoder's: another export's capability probe (which Mediabunny
 * caches) never sees it, so a probe made while an export runs is not answered by it.
 */
export const OPENH264_HINT = 'gladoffice-openh264'

/**
 * The switch for an export of this size; undefined outside the desktop app and for a size
 * it cannot encode (the export then writes WebM, as without it). The artboard's and the SVG
 * editor's exports both take it.
 */
export function nativeH264(
  width: number,
  height: number,
  signal?: AbortSignal,
  host: DesktopOpenH264 | null = desktopOpenH264(),
): OpenH264Env | undefined {
  return openH264Fits(width, height) ? openH264Env(host, signal) : undefined
}

/** Whether an export with `choice` encodes on the page: MediaRecorder, and OpenH264 (a worker has no IPC to the app). */
export function runsOnPage(choice: EncoderChoice): boolean {
  return choice.kind === 'recorder' || (choice.kind === 'webcodecs' && !!choice.openh264)
}

/**
 * What the notice says of OpenH264: `openh264` (it wrote the video; Cisco's credit),
 * `openh264-offer` (MP4 fell back with the switch off) or `openh264-unavailable` (it is on
 * but could not be used); null otherwise.
 */
export function openH264Note(
  want: string,
  choice: EncoderChoice,
  state: OpenH264State,
): 'openh264' | 'openh264-offer' | 'openh264-unavailable' | null {
  if (choice.kind === 'webcodecs' && choice.openh264) return 'openh264'
  if (want !== 'mp4' || choice.kind === 'gif' || choice.container === 'mp4') return null
  return state === 'off' ? 'openh264-offer' : state === 'failed' ? 'openh264-unavailable' : null
}

/** `avc1.PPCCLL` from the first SPS in `annexB`; Constrained Baseline 3.1 when there is none */
export function avcCodec(annexB: Uint8Array): string {
  for (let i = 0; i + 6 < annexB.length; i++) {
    if (
      annexB[i] === 0 &&
      annexB[i + 1] === 0 &&
      annexB[i + 2] === 1 &&
      (annexB[i + 3]! & 0x1f) === 7
    ) {
      const hex = (b: number) => b.toString(16).padStart(2, '0')
      return `avc1.${hex(annexB[i + 4]!)}${hex(annexB[i + 5]!)}${hex(annexB[i + 6]!)}`
    }
  }
  return 'avc1.42c01f'
}

type EncoderBase = typeof CustomVideoEncoder
type PacketClass = typeof EncodedPacket

/** Mediabunny's custom encoder over the app's OpenH264 (`host` answers null when no export uses it). */
export function encoderClass(
  Base: EncoderBase,
  Packet: PacketClass,
  host: () => DesktopOpenH264 | null,
) {
  // Mediabunny sets codec, config and onPacket on the instance before init
  return class OpenH264Encoder extends (Base as unknown as new () => {
    config: VideoEncoderConfig
    onPacket: (packet: EncodedPacket, meta?: EncodedVideoChunkMetadata) => unknown
  }) {
    /** only Mediabunny's bitrate candidate: the encoder runs in bitrate mode, so the export's quality is its bitrate */
    static supports(codec: string, config?: VideoEncoderConfig): boolean {
      return (
        codec === 'avc' &&
        host() !== null &&
        typeof config?.bitrate === 'number' &&
        config.contentHint === OPENH264_HINT
      )
    }
    private app: DesktopOpenH264 | null = null
    private session = 0
    private configured = false

    async init() {
      this.app = host()
      if (!this.app) throw new Error('OpenH264 is not in use')
      const { width, height, framerate, bitrate } = this.config
      this.session = await this.app.start({
        width,
        height,
        fps: framerate ?? 30,
        bitrate: bitrate ?? 4_000_000,
      })
    }

    async encode(
      sample: {
        timestamp: number
        duration: number
        codedWidth: number
        codedHeight: number
        allocationSize(): number
        copyTo(destination: Uint8Array): Promise<unknown>
      },
      options: VideoEncoderEncodeOptions,
    ) {
      const pixels = new Uint8Array(sample.allocationSize())
      await sample.copyTo(pixels)
      const out = await this.app!.encode(
        this.session,
        pixels,
        !!options.keyFrame,
        sample.timestamp * 1000,
      )
      if (!out.data.length) return // a skipped frame: the previous one stays on screen
      const packet = new Packet(
        out.data,
        out.key ? 'key' : 'delta',
        sample.timestamp,
        sample.duration,
      )
      if (this.configured) this.onPacket(packet)
      else {
        this.configured = true
        this.onPacket(packet, {
          decoderConfig: {
            codec: avcCodec(out.data),
            codedWidth: sample.codedWidth,
            codedHeight: sample.codedHeight,
            colorSpace: BT709_LIMITED,
          },
        })
      }
    }

    async flush() {
      // OpenH264 writes no B-frames and holds no frames back
    }

    async close() {
      if (this.app && this.session) await this.app.finish(this.session).catch(() => undefined)
      this.session = 0
    }
  }
}

/** the app's encoder while an OpenH264 export runs */
let active: DesktopOpenH264 | null = null
let registered = false

/**
 * Makes Mediabunny encode H.264 with the app's OpenH264 until the returned function is
 * called. Mediabunny tries custom encoders before WebCodecs; this one answers only meanwhile.
 */
export async function useOpenH264(
  host: DesktopOpenH264 | null = desktopOpenH264(),
): Promise<() => void> {
  if (!host) throw new Error('OpenH264 is not offered here')
  const { CustomVideoEncoder, EncodedPacket, registerEncoder } = await import('./media')
  if (!registered) {
    registerEncoder(
      encoderClass(CustomVideoEncoder, EncodedPacket, () => active) as unknown as EncoderBase,
    )
    registered = true
  }
  active = host
  return () => {
    if (active === host) active = null
  }
}
