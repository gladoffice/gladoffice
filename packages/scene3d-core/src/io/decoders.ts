// SPDX-License-Identifier: Apache-2.0
/**
 * The glTF decoders (docs/spec/scene3d.md, Saving and opening): three.js's own meshopt,
 * Draco and KTX2/Basis decoders, each imported only for a file that lists it. Their files
 * come from three's own `new URL(…, import.meta.url)` references, which the web build
 * emits into `assets/` (our own origin, kept by the service worker). Where there is no
 * `Worker` (Node: the CLI and the tests) Draco's worker code runs in the calling thread.
 */
import type { WebGLRenderer } from 'three'
import type { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { installDefaultPolicy } from '@gladoffice/platform/trusted-types'
import { ModelError, type Decoder } from './gltf'

/**
 * Sets each of `names` on `loader` (KTX2 transcodes for `renderer`); a decoder that does
 * not load stops with its name. Returns what frees their workers.
 */
export async function useDecoders(
  loader: GLTFLoader,
  names: Decoder[],
  renderer?: WebGLRenderer,
): Promise<() => void> {
  // the decoders start workers, also from a worker of ours (a Word file built off the page)
  installDefaultPolicy()
  const disposers: (() => void)[] = []
  const dispose = () => disposers.forEach((free) => free())
  for (const name of names) {
    try {
      if (name === 'meshopt') {
        const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js')
        await MeshoptDecoder.ready
        loader.setMeshoptDecoder(MeshoptDecoder)
      } else if (name === 'Draco') {
        const draco = await dracoLoader()
        disposers.push(() => draco.dispose())
        loader.setDRACOLoader(draco)
      } else if (renderer) {
        const { KTX2Loader } = await import('three/examples/jsm/loaders/KTX2Loader.js')
        const ktx2 = new KTX2Loader().detectSupport(renderer)
        disposers.push(() => ktx2.dispose())
        await ktx2.init()
        loader.setKTX2Loader(ktx2)
      }
    } catch {
      dispose()
      throw new ModelError('decoder', [name])
    }
  }
  return dispose
}

/**
 * Where the Draco decoder's two files are (URLs). Left empty, three's own
 * `DRACO_GLTF_CONFIG`, which the web build emits; the bundled CLI, whose chunks are not
 * where three's relative URLs point, sets the copies it ships (docs/spec/scene3d.md, CLI
 * packaging).
 */
export const dracoFiles: { js?: string; wasm?: string } = {}

/** DRACOLoader's private parts this module drives (three 0.187.0) */
interface DracoInternals {
  decoderConfig: object
  workerPool: ThreadWorker[]
  workerSourceURL: string
  _initDecoder(): Promise<void>
  _loadLibrary(url: string, type: 'text' | 'arraybuffer'): Promise<string | ArrayBuffer>
  _getWorker(taskID: number, taskCost: number): Promise<ThreadWorker>
}

interface ThreadWorker {
  _callbacks: Record<number, { resolve(message: unknown): void; reject(message: unknown): void }>
  _taskCosts: Record<number, number>
  _taskLoad: number
  onmessage: ((event: { data: DracoMessage }) => void) | null
  postMessage(data: unknown): void
  terminate(): void
}

interface DracoMessage {
  type: string
  id: number
}

/** a DRACOLoader on the glTF build of the decoder, its files read before it is used */
async function dracoLoader(): Promise<DRACOLoader> {
  const { DRACOLoader, DRACO_GLTF_CONFIG } =
    await import('three/examples/jsm/loaders/DRACOLoader.js')
  const { js, wasm } = dracoFiles
  const loader = new DRACOLoader().setDecoderPath(js && wasm ? { js, wasm } : DRACO_GLTF_CONFIG)
  const internal = loader as unknown as DracoInternals
  if (typeof Worker === 'undefined') inThread(internal)
  await internal._initDecoder()
  return loader
}

/** Node's own modules, reached without an import the browser build would refuse */
const node = <T>(id: string) =>
  (
    globalThis as { process?: { getBuiltinModule?(id: string): unknown } }
  ).process?.getBuiltinModule?.(id) as T | undefined

/**
 * Where there is no Worker: the decoder files are read from disk, and the worker's code
 * (three's decoder wrapper and its message handler) runs in this thread.
 */
/** the parts of `node:fs` and `node:buffer` used here (typed here: browser builds have no Node types) */
interface NodeFs {
  readFileSync(url: URL): {
    toString(encoding: 'utf8'): string
    buffer: ArrayBuffer
    byteOffset: number
    byteLength: number
  }
}
interface NodeBuffer {
  resolveObjectURL(id: string): Blob | undefined
}

function inThread(internal: DracoInternals) {
  const fs = node<NodeFs>('node:fs')
  const buffer = node<NodeBuffer>('node:buffer')
  if (!fs || !buffer) throw new Error('No Worker and no file system to decode Draco with')
  internal._loadLibrary = async (url, type) => {
    const bytes = fs.readFileSync(new URL(url))
    return type === 'text'
      ? bytes.toString('utf8')
      : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  }
  let worker: Promise<ThreadWorker> | null = null
  internal._getWorker = async (taskID, taskCost) => {
    await internal._initDecoder()
    worker ??= buffer.resolveObjectURL(internal.workerSourceURL)!.text().then(threadWorker)
    const ready = await worker
    if (!internal.workerPool.includes(ready)) {
      internal.workerPool.push(ready)
      ready.postMessage({ type: 'init', decoderConfig: internal.decoderConfig })
    }
    ready._taskCosts[taskID] = taskCost
    ready._taskLoad += taskCost
    return ready
  }
}

/** the worker's script run in this thread, answering as DRACOLoader's worker would */
function threadWorker(script: string): ThreadWorker {
  const worker: ThreadWorker = {
    _callbacks: {},
    _taskCosts: {},
    _taskLoad: 0,
    onmessage: ({ data }) => {
      const callback = worker._callbacks[data.id]
      if (data.type === 'decode') callback?.resolve(data)
      else if (data.type === 'error') callback?.reject(data)
    },
    postMessage: (data) => queueMicrotask(() => receive({ data })),
    terminate: () => {},
  }
  // the worker's global scope: the typed arrays it names by `self[type]`, and its reply
  const self = Object.assign(Object.create(globalThis) as object, {
    postMessage: (data: DracoMessage) => worker.onmessage?.({ data }),
  })
  // Node only (the browser runs this script in three's blob: worker): the wrapper's own
  // environment checks see no Node globals, so it takes the WebAssembly bytes it is given.
  const receive = new Function(
    'self',
    'process',
    'require',
    'module',
    `var onmessage;\n${script}\nreturn onmessage`,
  )(self) as (event: { data: unknown }) => void
  return worker
}
