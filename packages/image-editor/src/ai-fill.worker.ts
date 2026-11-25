// SPDX-License-Identifier: Apache-2.0
// The AI fill's worker (docs/spec/image-editor.md, Tools › Content-aware fill, AI mode): MI-GAN
// 512 (Places2, fp16) on the build's one onnxruntime-web (@gladoffice/heavy-files/ort), opened
// as Remove Background opens it; the model comes from the models' versioned folder. The page
// keeps the worker for a while after a fill and terminates it on Cancel (Off the page); the
// model's session stays open for the next fill. Its progress is the download's.
import { wholePercents } from '@gladoffice/platform/worker-task'
import { downloadBytes, loadFile, readList } from '@gladoffice/heavy-files'
import { hasGpu, openOrt, readOrt, runtimeBytes, withBackend, type Backend } from '@gladoffice/heavy-files/ort'
import { INPAINT_MODEL_FILE } from '@gladoffice/cutout/folder'

export interface AiFillRequest {
  /** the models' versioned folder's absolute URL, ending in `/` */
  folder: string
  /** the onnxruntime-web runtime's folder's absolute URL, ending in `/` */
  ort: string
  /** the model's side */
  size: number
  /** RGB, planar (3 × size × size) */
  image: Uint8Array
  /** size × size: 0 in the hole, 255 elsewhere (the model's convention) */
  mask: Uint8Array
}

/** the runtime and the model's session on `backend`; `progress` hears the share of the download done */
async function openSession(backend: Backend, request: AiFillRequest, progress: (share: number) => void) {
  const { folder } = request
  const [sizes, runtime] = await Promise.all([readList(folder), readOrt(request.ort)])
  // hosts compress the files on the way; the counts are the files' own bytes
  const total = downloadBytes(sizes, [INPAINT_MODEL_FILE]) + runtimeBytes(runtime, backend)
  let loaded = 0
  const onBytes = (count: number) => progress(total ? Math.min(1, (loaded += count) / total) : 0)
  const [model, ort] = await Promise.all([
    loadFile(folder, INPAINT_MODEL_FILE, sizes, onBytes),
    openOrt(runtime, backend, onBytes),
  ])
  const session = await ort.InferenceSession.create(model, {
    executionProviders: [backend],
    graphOptimizationLevel: 'all',
  })
  return { ort, session }
}

/**
 * the sessions opened, by backend and folders: the page keeps the worker for a while after
 * a fill (Off the page), and the next fill runs on the same session
 */
const sessions = new Map<string, ReturnType<typeof openSession>>()

/** runs the model on `backend`; `progress` hears the share of the download done (the first time) */
async function fillWith(
  backend: Backend,
  request: AiFillRequest,
  progress: (share: number) => void,
) {
  const { size, image, mask } = request
  const key = `${backend} ${request.folder} ${request.ort}`
  let opening = sessions.get(key)
  if (!opening) {
    opening = openSession(backend, request, progress)
    sessions.set(key, opening)
    // a backend that cannot open the model is tried again next time
    opening.catch(() => sessions.delete(key))
  }
  const { ort, session } = await opening
  try {
    const output = await session.run({
      image: new ort.Tensor('uint8', image, [1, 3, size, size]),
      mask: new ort.Tensor('uint8', mask, [1, 1, size, size]),
    })
    return output[session.outputNames[0]!]!.data as Uint8Array
  } catch (error) {
    // a session that cannot run the model is not kept
    sessions.delete(key)
    throw error
  }
}

/** WebGPU on a real adapter, else WebAssembly; WebAssembly too when the GPU cannot open or run the model */
export async function runFill(
  request: AiFillRequest,
  progress: (share: number) => void,
  fill: typeof fillWith = fillWith,
  gpu: () => Promise<boolean> = hasGpu,
): Promise<Uint8Array> {
  return withBackend((backend) => fill(backend, request, progress), gpu)
}

// the worker scope's class, looked up so that a page's typecheck without the WebWorker lib
// (the PDF app's reaches this file) still passes
const WorkerScope = (globalThis as { WorkerGlobalScope?: abstract new () => object })
  .WorkerGlobalScope
if (WorkerScope && self instanceof WorkerScope)
  self.onmessage = async (event: MessageEvent<AiFillRequest>) => {
    try {
      const progress = wholePercents((share) => self.postMessage({ progress: share }))
      const data = await runFill(event.data, progress)
      self.postMessage({ data }, { transfer: [data.buffer] })
    } catch (error) {
      self.postMessage({ error: String(error) })
    }
  }
