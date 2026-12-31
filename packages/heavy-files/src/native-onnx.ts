// SPDX-License-Identifier: Apache-2.0
/**
 * The desktop app's native ONNX Runtime behind the subset of onnxruntime-web the models use
 * (docs/spec/native-compute.md, ONNX Runtime, The page's side): `InferenceSession.create(model)`,
 * `inputNames`, `outputNames`, `run(feeds)` and `release()`, and `new Tensor(type, data, dims)`.
 * Tensors cross the IPC as raw bytes, never JSON. Worker side: Tauri's IPC is the page's only,
 * so a worker reaches it through a port the page hands over (`serveNativeOnnx`, ./native-page.ts).
 */
import { decodeFrame } from '@gladoffice/platform/native-compute'

/** `own`: the bytes are the call's alone, so they may move instead of being copied */
export type NativeInvoke = (
  cmd: string,
  bytes: Uint8Array,
  meta?: unknown,
  own?: boolean,
) => Promise<Uint8Array>

/**
 * A model's bytes, or how to read them: a large model is read when its session opens and not
 * held beside it. What the reader answers is the session's own.
 */
export type NativeModel = Uint8Array | (() => Promise<Uint8Array>)

// the types native_onnx_run takes; any other (float16 too) is refused before the call, so the
// model falls back to onnxruntime-web
const ARRAYS = {
  float32: Float32Array,
  int64: BigInt64Array,
  int32: Int32Array,
  uint8: Uint8Array,
  int8: Int8Array,
  bool: Uint8Array,
} as const
type NativeType = keyof typeof ARRAYS
type NativeData = Float32Array | BigInt64Array | Int32Array | Uint8Array | Int8Array

export class NativeTensor {
  constructor(
    readonly type: NativeType,
    readonly data: NativeData,
    readonly dims: readonly number[] = [data.length],
  ) {
    if (!Object.hasOwn(ARRAYS, type)) throw new Error(`Native ONNX has no ${type} tensors`)
  }
}

/** a value a session keeps (`NativeSession.kept`), a feed of later runs */
class NativeKept {
  constructor(
    readonly session: number,
    readonly name: string,
  ) {}
}

interface TensorMeta {
  name: string
  dtype: NativeType
  dims: readonly number[]
  offset: number
  length: number
  unorm8?: true
}
type KeptInput = { name: string; kept: { session: number; name: string } }

/**
 * A run in 8-bit pixels (native-compute.md, Commands): `unorm8` is the block side its float32
 * outputs are averaged over; its uint8 feeds are pixels the model reads as float32 (byte / 255).
 * `keep`: outputs by name that stay with the session, each under the name given until that name
 * is used again; `outputs`: those answered (default: every other one).
 */
export interface NativeRunOptions {
  unorm8?: number
  keep?: Record<string, string>
  outputs?: readonly string[]
}

/** the feeds as `native_onnx_run`'s body (the tensors' bytes, one after another) and metadata */
function encodeFeeds(
  session: number,
  feeds: Record<string, NativeTensor | NativeKept>,
  options: NativeRunOptions = {},
): { bytes: Uint8Array; meta: NativeRunOptions & { session: number; inputs: unknown[] } } {
  const { unorm8 } = options
  let offset = 0
  const sent: { at: number; data: NativeData }[] = []
  const inputs = Object.entries(feeds).map(([name, feed]): TensorMeta | KeptInput => {
    if (feed instanceof NativeKept)
      return { name, kept: { session: feed.session, name: feed.name } }
    const { type, dims, data } = feed
    const pixels = unorm8 !== undefined && type === 'uint8'
    const dtype = pixels ? 'float32' : type
    const input: TensorMeta = { name, dtype, dims, offset, length: data.byteLength }
    if (pixels) input.unorm8 = true
    sent.push({ at: offset, data })
    offset += data.byteLength
    return input
  })
  const bytes = new Uint8Array(offset)
  for (const { at, data } of sent)
    bytes.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), at)
  return { bytes, meta: { ...options, session, inputs } }
}

/** `native_onnx_run`'s frame as tensors by name */
function decodeOutputs(frame: Uint8Array): Record<string, NativeTensor> {
  const { meta, bytes } = decodeFrame(frame)
  const outputs: Record<string, NativeTensor> = {}
  for (const { name, dtype, dims, offset, length } of (meta as { outputs: TensorMeta[] }).outputs) {
    if (!Object.hasOwn(ARRAYS, dtype)) throw new Error(`Native ONNX returned a ${dtype} tensor`)
    if (offset + length > bytes.byteLength) throw new Error('A native tensor is cut short')
    // a copy: a typed array needs its element's alignment, the frame's offsets have none
    const own = bytes.slice(offset, offset + length).buffer
    outputs[name] = new NativeTensor(dtype, new ARRAYS[dtype](own), dims)
  }
  return outputs
}

interface Loaded {
  session: number
  provider: string
  inputs: { name: string }[]
  outputs: { name: string }[]
}

// native on the CPU measured about WebAssembly's speed on the picture models, and WebGPU (where
// there is one) beats it: their loads ask for a GPU provider only, so a GPU that cannot open the
// model leaves it to the web path (native-compute.md, The page's side)
const GPU_ONLY: readonly string[] = ['cuda', 'directml', 'coreml']
// Rust's answer for a session it closed (its four-session cap)
const NOT_OPEN = 'The session is not open.'

async function load(
  invoke: NativeInvoke,
  model: NativeModel,
  providers: readonly string[],
): Promise<Loaded> {
  const own = typeof model === 'function'
  const answer = await invoke('native_onnx_load', own ? await model() : model, { providers }, own)
  const loaded = JSON.parse(new TextDecoder().decode(answer)) as Loaded
  if (!providers.includes(loaded.provider)) {
    await invoke('native_onnx_release', new Uint8Array(0), { session: loaded.session }).catch(
      () => {},
    )
    throw new Error(`The native runtime opened the model on the ${loaded.provider} only`)
  }
  return loaded
}

export class NativeSession {
  private constructor(
    private readonly invoke: NativeInvoke,
    // kept to open the model again when the app closed its session
    private readonly model: NativeModel,
    private readonly providers: readonly string[],
    private id: number,
    readonly provider: string,
    readonly inputNames: readonly string[],
    readonly outputNames: readonly string[],
  ) {}

  static async create(
    invoke: NativeInvoke,
    model: NativeModel,
    providers = GPU_ONLY,
  ): Promise<NativeSession> {
    const { session, provider, inputs, outputs } = await load(invoke, model, providers)
    const names = (list: { name: string }[]) => list.map(({ name }) => name)
    const io = [names(inputs), names(outputs)] as const
    return new NativeSession(invoke, model, providers, session, provider, ...io)
  }

  /** the value a run kept under `name` */
  kept(name: string): NativeKept {
    return new NativeKept(this.id, name)
  }

  async run(
    feeds: Record<string, NativeTensor | NativeKept>,
    options?: NativeRunOptions,
  ): Promise<Record<string, NativeTensor>> {
    const once = () => {
      const { bytes, meta } = encodeFeeds(this.id, feeds, options)
      return this.invoke('native_onnx_run', bytes, meta)
    }
    try {
      return decodeOutputs(await once())
    } catch (error) {
      if (!String(error).includes(NOT_OPEN)) throw error
      // the app closed it for a newer one: open the model again, once
      this.id = (await load(this.invoke, this.model, this.providers)).session
      return decodeOutputs(await once())
    }
  }

  async release(): Promise<void> {
    await this.invoke('native_onnx_release', new Uint8Array(0), { session: this.id })
  }
}

/** the onnxruntime-web subset, native, on the first of `providers` that opens the model */
export const nativeOrt = (invoke: NativeInvoke, providers?: readonly string[]) => ({
  Tensor: NativeTensor,
  InferenceSession: {
    create: (model: NativeModel) => NativeSession.create(invoke, model, providers),
  },
})

/** the message that hands a worker its port to the page's native calls, or none */
export const NATIVE_HELLO = 'gladoffice-native-onnx'
/** a page that never says hello (a worker no page serves) means no native runtime */
const HELLO_WAIT_MS = 3000

const WorkerScope = (globalThis as { WorkerGlobalScope?: abstract new () => object })
  .WorkerGlobalScope
const inWorker = Boolean(WorkerScope && globalThis instanceof WorkerScope)

/** the page's port, and whether the app's runs take 8-bit pixels (its caps' `onnx.unorm8`) */
type Hello = { port: MessagePort; unorm8: boolean } | null
let hello: (answer: Hello) => void = () => {}
const pageHello = new Promise<Hello>((resolve) => (hello = resolve))
// registered while the worker's modules load, so before the worker's own `onmessage`: the hello
// never reaches the worker's request handler
if (inWorker)
  globalThis.addEventListener('message', (event) => {
    const data = (event as MessageEvent).data as {
      type?: string
      port?: MessagePort | null
      unorm8?: boolean
    }
    if (data?.type !== NATIVE_HELLO) return
    event.stopImmediatePropagation()
    hello(data.port ? { port: data.port, unorm8: data.unorm8 === true } : null)
  })

const answer = () =>
  Promise.race([
    pageHello,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), HELLO_WAIT_MS)),
  ])
const port = async () => (await answer())?.port ?? null

/** whether this worker's page offers the native runtime */
export const hasNative = async (): Promise<boolean> => inWorker && (await port()) !== null

/** whether the page's native runtime takes runs in 8-bit pixels (`NativeRunOptions`) */
export const nativeTakesUnorm8 = async (): Promise<boolean> =>
  inWorker && (await answer())?.unorm8 === true

const waiting = new Map<number, { resolve(bytes: Uint8Array): void; reject(error: Error): void }>()
let nextCall = 0
let listening = false

/** a native call through the page */
export const invokeViaPage: NativeInvoke = async (cmd, bytes, meta, own = false) => {
  const to = await port()
  if (!to) throw new Error('No native ONNX Runtime here')
  if (!listening) {
    listening = true
    to.onmessage = ({ data }: MessageEvent<{ id: number; bytes?: Uint8Array; error?: string }>) => {
      const call = waiting.get(data.id)
      waiting.delete(data.id)
      if (data.bytes) call?.resolve(data.bytes)
      else call?.reject(new Error(data.error ?? 'Native ONNX call failed'))
    }
  }
  const id = nextCall++
  // a run's body is encodeFeeds' own copy, so it moves; a model's bytes are copied, as the
  // session keeps them to load again and the caller's web fallback opens them
  const transfer = own || cmd === 'native_onnx_run' ? [bytes.buffer as ArrayBuffer] : []
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    to.postMessage({ id, cmd, bytes, meta }, transfer)
  })
}
