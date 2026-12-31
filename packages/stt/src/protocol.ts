// SPDX-License-Identifier: Apache-2.0
// The transcription worker's protocol (docs/spec/stt.md, 2): the page sends `transcribe`
// with the audio, the worker answers with progress (the first-use download,
// then the work done), the transcript, or an error. `cancel` stops a request, queued or
// running. A model is opened once per worker and kept; a failed open is forgotten, so the next
// request opens it again, from the pieces that arrived (each is checked before it is kept). When
// the desktop app's larger model fails, a smaller one this device holds does the work
// (docs/spec/stt.md, 11).
import {
  LARGE_MODEL,
  type SttModel,
  type SttProgress,
  type TranscribeRequest,
  type Transcript,
} from './api'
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
  | ({
      type: 'transcribe'
      id: number
      request: TranscribeRequest
      /** this computer cannot run the larger model asked for now */
      unfit?: boolean
    } & SttFolders)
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

/** handles the page's messages; `smaller`: the model on this device that stands in for the larger one */
export function sttHandler(
  open: OpenStt,
  post: (reply: SttReply) => void,
  smaller: (folders: SttFolders, signal: AbortSignal) => Promise<SttModel | undefined>,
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
      const transcribe = async (model: SttModel): Promise<Transcript> => {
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
        const stt = await session
        try {
          return await transcribeOpened(stt, request, {
            signal,
            onProgress: (progress) => post({ type: 'progress', id, progress }),
          })
        } catch (error) {
          if (signal.aborted) throw error
          // a runtime that failed is not used again
          opened.delete(model)
          void stt.native?.close()
          throw error
        }
      }
      const run = async (): Promise<Transcript> => {
        const model = request.model ?? 'base'
        try {
          if (message.unfit) throw new Error('There is not enough free memory')
          return await transcribe(model)
        } catch (error) {
          if (model !== LARGE_MODEL || signal.aborted) throw error
          console.warn('GladOffice: the larger speech model failed', error)
          const instead = await smaller(message, signal)
          if (!instead) throw error
          return { ...(await transcribe(instead)), instead }
        }
      }
      try {
        post({ type: 'result', id, transcript: await run() })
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
