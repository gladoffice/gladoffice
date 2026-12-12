// SPDX-License-Identifier: Apache-2.0
import type { StereoBuffer } from '@gladoffice/music-core'
import { lossyHeadroom } from '@gladoffice/music-core/synth/lossy-headroom'
import type { AudioFormat } from './audio-formats'
import { encodeOpus } from '@gladoffice/audio-core/encoders/opus'
import { wholePercents } from '@gladoffice/platform/worker-task'

addEventListener(
  'message',
  async (
    event: MessageEvent<{ buffer: StereoBuffer; format: AudioFormat; masterOnly?: boolean }>,
  ) => {
    try {
      const { buffer, format, masterOnly } = event.data
      // the buffer is this Worker's own copy, so the player keeps its samples; the true-peak
      // scan of a long song stays off the page (synthesizer.md, Master)
      if (format !== 'flac') lossyHeadroom(buffer.left, buffer.right)
      if (masterOnly) {
        postMessage({ buffer }, { transfer: [buffer.left.buffer, buffer.right.buffer] })
        return
      }
      // the share encoded, as whole percents (the MP3 encoder is one call and counts none)
      const progress = wholePercents((share) => postMessage({ progress: share }))
      // an empty song: Music asks for notes (the shared Opus encoder writes a zero-length file)
      if (format === 'ogg' && !buffer.left.length)
        throw new Error('There is no audio to export. Add notes and try again.')
      const bytes =
        format === 'mp3'
          ? await (
              await import('@gladoffice/audio-core/encoders/encode')
            ).encodeAudio([buffer.left, buffer.right], buffer.sampleRate, 'mp3')
          : format === 'm4a'
            ? await (await import('./aac-encode')).encodeM4a(buffer, progress)
            : format === 'flac'
              ? (await import('@gladoffice/music-core/flac')).encodeFlacAudio(buffer, 24, progress)
              : await encodeOpus(buffer, progress)
      postMessage({ bytes }, { transfer: [bytes.buffer] })
    } catch (error) {
      postMessage({ error: error instanceof Error ? error.message : String(error) })
    }
  },
)
