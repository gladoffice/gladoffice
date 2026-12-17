// SPDX-License-Identifier: Apache-2.0
/**
 * The speech worker's protocol (docs/spec/tts.md, 2 and 6): the page sends `speak` requests,
 * the worker answers with download progress (first use only), each chunk as soon as it is
 * ready (its audio transferred), then `done`, or an error. `cancel` stops a request at once,
 * queued or running. The model is opened once per worker and kept; a failed open is forgotten
 * so the next request tries again, and a cancelled first download keeps nothing partial.
 */
import { PieceSizeError } from '@gladoffice/heavy-files'
import type { SpeakRequest, SpeechChunk, SpeechResult } from './api'
import { speakOpened, type OpenedSpeech } from './engine'
import { speakWhole } from './whole'

/** the service worker's cache of the speech files */
export const SPEECH_CACHE = 'gladoffice-tts'

/** the speech files' folder and the onnxruntime-web runtime's, absolute URLs ending in `/` */
export interface SpeechFolders {
  folder: string
  ort: string
}

export type TtsRequest =
  | ({
      type: 'speak'
      id: number
      request: SpeakRequest
      /** answer with the whole result (`result`, with its WAV file) instead of each chunk */
      whole?: boolean
    } & SpeechFolders)
  | { type: 'cancel'; id: number }

export type TtsReply =
  | { type: 'progress'; id: number; loaded: number; total: number }
  | { type: 'chunk'; id: number; chunk: SpeechChunk }
  | { type: 'result'; id: number; result: SpeechResult }
  | { type: 'done'; id: number }
  | { type: 'error'; id: number; message: string }

export type OpenSpeech = (
  folders: SpeechFolders,
  progress: (loaded: number, total: number) => void,
  signal: AbortSignal,
) => Promise<OpenedSpeech>

/**
 * handles the page's messages; `forget` drops what a cancelled first download stored, and all
 * of the folder when a piece of it has the wrong size
 */
export function speechHandler(
  open: OpenSpeech,
  post: (reply: TtsReply, transfer?: Transferable[]) => void,
  forget: (folder: string) => Promise<void> = async () => {},
): (message: TtsRequest) => Promise<void> {
  let opened: Promise<OpenedSpeech> | null = null
  let queue = Promise.resolve()
  const running = new Map<number, AbortController>()
  return (message) => {
    if (message.type === 'cancel') {
      running.get(message.id)?.abort(new DOMException('Cancelled', 'AbortError'))
      return Promise.resolve()
    }
    const { id, request } = message
    const abort = new AbortController()
    running.set(id, abort)
    return (queue = queue.then(async () => {
      const signal = abort.signal
      try {
        signal.throwIfAborted()
        // a failed open is forgotten, and a cancelled one's stored files with it before this
        // request answers, so a Retry queued behind it never downloads while they go
        opened ??= open(
          message,
          (loaded, total) => post({ type: 'progress', id, loaded, total }),
          signal,
        ).catch(async (error: unknown) => {
          opened = null
          if (signal.aborted) await forget(message.folder)
          throw error
        })
        const speech = await opened
        if (message.whole) {
          const result = await speakWhole(speakOpened(speech, request, signal))
          post({ type: 'result', id, result }, [
            result.audio.buffer as ArrayBuffer,
            result.wav.buffer as ArrayBuffer,
          ])
        } else
          for await (const chunk of speakOpened(speech, request, signal))
            post({ type: 'chunk', id, chunk }, [chunk.audio.buffer as ArrayBuffer])
        post({ type: 'done', id })
      } catch (error) {
        // a model that failed to run is opened again for the next request (the desktop app's
        // native runtime then gives way to WebAssembly, native-compute.md)
        if (!signal.aborted) opened = null
        // a damaged stored piece would fail every Retry the same way: download it again
        if (error instanceof PieceSizeError) await forget(message.folder)
        post({
          type: 'error',
          id,
          message: signal.aborted
            ? 'AbortError'
            : error instanceof Error
              ? error.message
              : String(error),
        })
      } finally {
        running.delete(id)
      }
    }))
  }
}
