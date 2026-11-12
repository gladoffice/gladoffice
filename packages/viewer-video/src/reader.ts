// SPDX-License-Identifier: Apache-2.0
/**
 * The video as the agent reads it (docs/spec/viewers.md, AI): container, duration, size,
 * and, where the container tells them, the frame rate and the tracks (read by the muxer
 * library Save As already uses). Loaded with the first agent call.
 */
import type { ViewerReader } from '@gladoffice/viewer-kit'

const CONTAINERS: Record<string, string> = {
  mp4: 'MP4',
  m4v: 'MP4',
  mov: 'QuickTime',
  webm: 'WebM',
}

export interface VideoMeta {
  name: string
  /** bytes */
  size: number
  /** seconds */
  duration: number
  width: number
  height: number
}
export interface VideoTracks {
  frameRate?: number
  tracks: Record<string, unknown>[]
}

/** the frame rate and the tracks, read from the file's container */
export async function probeTracks(blob: Blob): Promise<VideoTracks> {
  const { BlobSource, Input, MATROSKA, MP4, QTFF, WEBM } = await import('./media')
  const input = new Input({ source: new BlobSource(blob), formats: [MP4, QTFF, WEBM, MATROSKA] })
  try {
    const tracks: Record<string, unknown>[] = []
    let frameRate: number | undefined
    for (const track of await input.getTracks()) {
      if (track.isVideoTrack()) {
        frameRate ??= (await track.computePacketStats(100)).averagePacketRate
        tracks.push({
          type: 'video',
          codec: track.codec,
          width: track.displayWidth,
          height: track.displayHeight,
        })
      } else if (track.isAudioTrack())
        tracks.push({
          type: 'audio',
          codec: track.codec,
          channels: track.numberOfChannels,
          sampleRate: track.sampleRate,
          ...(track.languageCode !== 'und' ? { language: track.languageCode } : {}),
        })
      else tracks.push({ type: track.type, codec: track.codec })
    }
    return { ...(frameRate ? { frameRate: Math.round(frameRate * 100) / 100 } : {}), tracks }
  } finally {
    input.dispose()
  }
}

export function videoReader(meta: VideoMeta, probe: () => Promise<VideoTracks>): ViewerReader {
  let known: Promise<Record<string, unknown>> | undefined
  const info = () =>
    (known ??= probe()
      .catch(() => ({}))
      .then((tracks) => ({
        container: CONTAINERS[/\.([^.]+)$/.exec(meta.name)?.[1]?.toLowerCase() ?? ''] ?? 'video',
        duration: meta.duration,
        width: meta.width,
        height: meta.height,
        size: meta.size,
        ...tracks,
      })))
  return {
    async info() {
      return { ...(await info()), parts: ['info'] }
    },
    async read({ part = 'info' }) {
      if (part !== 'info') throw new Error(`Unknown part "${part}"; the only part is info.`)
      return { data: await info() }
    },
  }
}
