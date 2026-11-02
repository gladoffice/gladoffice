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
/** each backend's runtime there: its script and the WebAssembly binary it loads */
export const RUNTIMES = {
  webgpu: { script: 'ort.webgpu.min.mjs', binary: 'ort-wasm-simd-threaded.asyncify.wasm' },
  wasm: { script: 'ort.wasm.min.mjs', binary: 'ort-wasm-simd-threaded.wasm' },
} as const

/** the folder's list of files (`files.json`): each file's size in bytes, a list of pieces
 * when it is above the host's file limit and split */
export const LIST_FILE = 'files.json'
export type FileSizes = Record<string, number[]>

export interface CutRequest {
  type: 'cut'
  id: number
  /** absolute URL of the versioned folder with the model and the runtime, ending in `/` */
  folder: string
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
  folder: string,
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
        runtime ??= open(request.folder, (loaded, total) =>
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

/**
 * Download a file's pieces (one or more URLs) and join them, reporting bytes as they
 * arrive. A host's fallback page or an error status is a failure, never data.
 */
export async function download(
  urls: string[],
  onBytes: (count: number) => void,
  fetcher: typeof fetch = fetch,
): Promise<Uint8Array> {
  const parts = await Promise.all(
    urls.map(async (url) => {
      const response = await fetcher(url)
      const type = response.headers.get('content-type') ?? ''
      if (!response.ok || type.startsWith('text/html')) throw new Error(`Cannot load ${url}`)
      if (!response.body) {
        const bytes = new Uint8Array(await response.arrayBuffer())
        onBytes(bytes.length)
        return bytes
      }
      const chunks: Uint8Array[] = []
      const reader = response.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        onBytes(value.length)
      }
      return join(chunks)
    }),
  )
  return join(parts)
}

function join(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0]!
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

/** the URLs of a file's pieces: the file itself, or `name.0.ext`, `name.1.ext`, … */
export function pieceUrls(folder: string, name: string, sizes: FileSizes): string[] {
  const pieces = sizes[name] ?? [0]
  if (pieces.length === 1) return [folder + name]
  const dot = name.lastIndexOf('.')
  return pieces.map((_, i) => `${folder}${name.slice(0, dot)}.${i}${name.slice(dot)}`)
}
