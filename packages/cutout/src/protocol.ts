// SPDX-License-Identifier: Apache-2.0
/**
 * The one-click cut-out's worker protocol (docs/spec/editors.md, Remove Background): the
 * page sends the picture's pixels, the worker answers with download progress and then the
 * alpha mask, or an error. The model runtime is opened once per worker and kept; a failed
 * open is forgotten, so the next request tries again.
 */
import type { Pixels } from './colour'
import { MODEL_SIZE, modelInput, subjectMask } from './mask'

/** the model, in the versioned folder (docs/spec/architecture.md, Heavy files on use) */
export const MODEL_FILE = 'u2netp_fp16.onnx'
export { INPAINT_MODEL_FILE } from './folder'

export interface CutRequest {
  type: 'cut'
  id: number
  /** absolute URL of the versioned folder with the model, ending in `/` */
  folder: string
  /** absolute URL of the onnxruntime-web runtime's folder (`@gladoffice/heavy-files/ort`) */
  ort: string
  width: number
  height: number
  data: Uint8ClampedArray
}

export type CutReply =
  | { type: 'progress'; id: number; loaded: number; total: number }
  | { type: 'mask'; id: number; mask: Uint8ClampedArray; backend: string }
  | { type: 'error'; id: number; message: string }

/** an opened model: input tensor (1 × 3 × size × size) in, the first output out */
export interface Runtime {
  backend: string
  run(input: Float32Array, size: number): Promise<ArrayLike<number>>
}

type OpenRuntime = (
  folders: { folder: string; ort: string },
  progress: (loaded: number, total: number) => void,
) => Promise<Runtime>

/** handles requests one after the other; `post` sends a reply (with what it may transfer) */
export function cutoutHandler(
  open: OpenRuntime,
  post: (reply: CutReply, transfer?: Transferable[]) => void,
): (request: CutRequest) => Promise<void> {
  let runtime: Promise<Runtime> | null = null
  let queue = Promise.resolve()
  return (request) =>
    (queue = queue.then(async () => {
      const { id, width, height, data } = request
      try {
        runtime ??= open({ folder: request.folder, ort: request.ort }, (loaded, total) =>
          post({ type: 'progress', id, loaded, total }),
        )
        const model = await runtime
        const pixels: Pixels = { width, height, data }
        const output = await model.run(modelInput(pixels), MODEL_SIZE)
        const mask = subjectMask(output, width, height)
        post({ type: 'mask', id, mask, backend: model.backend }, [mask.buffer])
      } catch (error) {
        runtime = null
        post({ type: 'error', id, message: error instanceof Error ? error.message : String(error) })
      }
    }))
}
