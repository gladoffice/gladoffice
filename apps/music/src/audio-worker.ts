// SPDX-License-Identifier: Apache-2.0
import type { StereoBuffer } from '@gladoffice/music-core'
import type { AudioFormat } from './audio-encode'
import { encodeOpus } from '@gladoffice/audio-core/encoders/opus'

addEventListener(
  'message',
  async (event: MessageEvent<{ buffer: StereoBuffer; format: AudioFormat }>) => {
    try {
      const { buffer, format } = event.data
      // an empty song: Music asks for notes (the shared Opus encoder writes a zero-length file)
      if (format === 'ogg' && !buffer.left.length)
        throw new Error('There is no audio to export. Add notes and try again.')
      const bytes =
        format === 'mp3'
          ? await (await import('@gladoffice/audio-core/encoders/mp3')).encodeMp3(buffer)
          : format === 'm4a'
            ? await (await import('./aac-encode')).encodeM4a(buffer)
            : format === 'flac'
              ? (await import('@gladoffice/music-core/flac')).encodeFlacAudio(buffer, 24)
              : await encodeOpus(buffer)
      postMessage({ bytes }, { transfer: [bytes.buffer] })
    } catch (error) {
      postMessage({ error: error instanceof Error ? error.message : String(error) })
    }
  },
)
