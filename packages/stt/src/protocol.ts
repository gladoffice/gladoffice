// SPDX-License-Identifier: Apache-2.0
// The transcription worker's protocol (docs/spec/stt.md, 2): the page sends `transcribe`
// with the audio, the worker answers with progress (the first-use download,
// then the work done), the transcript, or an error. `cancel` stops a request, queued or
// running. A model is opened once per worker and kept; a failed open is forgotten, so the next
// request opens it again, from the pieces that arrived (each is checked before it is kept).
import type { SttModel, SttProgress, TranscribeRequest, Transcript } from './api'
import { transcribeOpened, type OpenedStt } from './transcribe'

/**
 * the folder of the build's list of models, the site that serves them and the onnxruntime-web
 * runtime's folder, absolute URLs ending in `/`
 */
export interface SttFolders {
  folder: string
  site: string
  ort: string
}

export type SttRequest =
  | ({ type: 'transcribe'; id: number; request: TranscribeRequest } & SttFolders)
  | { type: 'cancel'; id: number }

export type SttReply =
  | { type: 'progress'; id: number; progress: SttProgress }
  | { type: 'result'; id: number; transcript: Transcript }
  | { type: 'error'; id: number; message: string }

export type OpenStt = (
  model: SttModel,
  folders: SttFolders,
  progress: (loaded: number, total: number) => void,
  signal: AbortSignal,
) => Promise<OpenedStt>

/** handles the page's messages */
export function sttHandler(
  open: OpenStt,
  post: (reply: SttReply) => void,
): (message: SttRequest) => Promise<void> {
  const opened = new Map<SttModel, Promise<OpenedStt>>()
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
      const model = request.model ?? 'base'
      try {
        signal.throwIfAborted()
        let session = opened.get(model)
        if (!session) {
          session = open(
            model,
            message,
            (loaded, total) =>
              post({ type: 'progress', id, progress: { stage: 'download', loaded, total } }),
            signal,
          )
          session.catch(() => opened.delete(model))
          opened.set(model, session)
        }
        const transcript = await transcribeOpened(await session, request, {
          signal,
          onProgress: (progress) => post({ type: 'progress', id, progress }),
        })
        post({ type: 'result', id, transcript })
      } catch (error) {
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
