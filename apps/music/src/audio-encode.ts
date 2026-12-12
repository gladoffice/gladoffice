// SPDX-License-Identifier: Apache-2.0
/** Compressed audio export, isolated from playback in a short-lived module Worker. */
import type { StereoBuffer } from '@gladoffice/music-core'
import { invokeNative, nativeCaps, withNativeFallback } from '@gladoffice/platform/native-compute'
import { runWorkerTask, untilAborted } from '@gladoffice/platform/worker-task'
import type { AudioFormat } from './audio-formats'

/**
 * The file's bytes, encoded in a short-lived Worker. `progress` hears the share encoded
 * where the encoder counts it (Ogg, M4A, FLAC); aborting `signal` terminates the Worker
 * and rejects as a cancellation (docs/spec/music.md, Interchange).
 */
export async function encodeAudio(
  buffer: StereoBuffer,
  format: AudioFormat,
  options: { signal?: AbortSignal; progress?: (share: number) => void } = {},
): Promise<Uint8Array> {
  if (typeof Worker === 'undefined')
    throw new Error('This browser cannot run the audio encoder. Choose WAV export instead.')
  options.signal?.throwIfAborted()
  // the Worker applies a lossy export's headroom (synthesizer.md, Master) before it encodes
  const inWorker = async <T>(masterOnly?: boolean) =>
    runWorkerTask<T>(
      new Worker(new URL('./audio-worker.ts', import.meta.url), { type: 'module' }),
      { buffer, format, ...(masterOnly ? { masterOnly } : {}) },
      { ...options, failure: 'The audio encoder failed. Choose WAV instead.' },
    )
  const encoded = async () => (await inWorker<{ bytes: Uint8Array }>()).bytes
  // the desktop app's native encoder, the same file (docs/spec/native-compute.md, MP3 encoding)
  const native =
    format === 'mp3' && (await nativeCaps())?.mp3
      ? await (async () => {
          const mastered = (await inWorker<{ buffer: StereoBuffer }>(true)).buffer
          return (await import('@gladoffice/audio-core/encoders/encode')).nativeMp3(
            [mastered.left, mastered.right],
            mastered.sampleRate,
          )
        })()
      : null
  if (!native) return encoded()
  // the native call cannot be stopped: a Cancel ends the export at once and its file is dropped
  return untilAborted(
    withNativeFallback(() => invokeNative(...native), encoded, 'mp3'),
    options.signal,
  )
}
