// SPDX-License-Identifier: Apache-2.0
// docs/spec/native-compute.md, ONNX Runtime, The page's side: the desktop app's native ONNX
// Runtime behind the subset of onnxruntime-web the models use, its tensors as raw bytes and
// frames, and onnxruntime-web on any native failure. A stand-in plays the Rust side.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nativeFirst, runtimeBytes, withBackend } from '../src/ort'
import {
  NativeSession,
  NativeTensor,
  nativeOrt,
  NATIVE_HELLO,
  type NativeInvoke,
} from '../src/native-onnx'
import { serveNativeOnnx } from '../src/native-page'

type Meta = { name: string; dtype: string; dims: number[]; offset: number; length: number }

const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

function frame(meta: unknown, bytes: Uint8Array = new Uint8Array(0)): Uint8Array {
  const head = json(meta)
  const out = new Uint8Array(4 + head.length + bytes.length)
  new DataView(out.buffer).setUint32(0, head.length, true)
  out.set(head, 4)
  out.set(bytes, 4 + head.length)
  return out
}

const loaded = (outputs: string[]) =>
  json({
    session: 7,
    provider: 'cuda',
    inputs: [{ name: 'a', dtype: 'float32', dims: [-1] }],
    outputs: outputs.map((name) => ({ name, dtype: 'float32', dims: [-1] })),
  })

/**
 * the Rust side's stand-in: a model whose outputs are its inputs, renamed `out_<name>` (an
 * unorm8 input's bytes answered as uint8)
 */
function echoRuntime() {
  const calls: { cmd: string; meta: unknown }[] = []
  const invoke: NativeInvoke = async (cmd, bytes, meta) => {
    calls.push({ cmd, meta })
    if (cmd === 'native_onnx_load') return loaded(['out_a'])
    if (cmd === 'native_onnx_run') {
      const { inputs } = meta as { inputs: (Meta & { unorm8?: true })[] }
      const outputs = inputs.map(({ unorm8, ...input }) => ({
        ...input,
        name: `out_${input.name}`,
        ...(unorm8 && { dtype: 'uint8' }),
      }))
      return frame({ outputs, ms: 1 }, bytes)
    }
    return new Uint8Array(0)
  }
  return { invoke, calls }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.doUnmock('@gladoffice/platform/native-compute')
})

describe('native ONNX session', () => {
  it('opens a model, names its inputs and outputs, and releases it', async () => {
    const { invoke, calls } = echoRuntime()
    const session = await nativeOrt(invoke).InferenceSession.create(new Uint8Array([1, 2]))
    expect(session.inputNames).toEqual(['a'])
    expect(session.outputNames).toEqual(['out_a'])
    await session.release()
    expect(calls.map(({ cmd }) => cmd)).toEqual(['native_onnx_load', 'native_onnx_release'])
    expect(calls[1]!.meta).toEqual({ session: 7 })
  })

  it('reads a model given as a reader when a session opens, and gives its bytes away', async () => {
    const seen: [number, boolean | undefined][] = []
    const { invoke } = echoRuntime()
    const spy: NativeInvoke = (cmd, bytes, meta, own) => {
      if (cmd === 'native_onnx_load') seen.push([bytes.length, own])
      return invoke(cmd, bytes, meta)
    }
    const read = vi.fn(async () => new Uint8Array(3))
    await NativeSession.create(spy, read)
    await NativeSession.create(spy, new Uint8Array(2))
    expect(read).toHaveBeenCalledOnce()
    expect(seen).toEqual([
      [3, true],
      [2, false],
    ])
  })

  it('round-trips float32, int64 and uint8 tensors through a frame', async () => {
    const { invoke, calls } = echoRuntime()
    const session = await NativeSession.create(invoke, new Uint8Array(1))
    // a view at an odd offset: the bytes sent are the view's, not its buffer's
    const odd = new Uint8Array([9, 1, 2, 3]).subarray(1)
    const out = await session.run({
      u8: new NativeTensor('uint8', odd, [1, 3]),
      f32: new NativeTensor('float32', Float32Array.from([1.5, -2]), [1, 2]),
      i64: new NativeTensor('int64', BigInt64Array.from([3n, -4n]), [2]),
    })
    expect(Array.from(out.out_f32!.data as Float32Array)).toEqual([1.5, -2])
    expect(out.out_f32!.dims).toEqual([1, 2])
    expect(Array.from(out.out_i64!.data as BigInt64Array)).toEqual([3n, -4n])
    expect(Array.from(out.out_u8!.data as Uint8Array)).toEqual([1, 2, 3])
    const { session: id, inputs } = calls[1]!.meta as { session: number; inputs: Meta[] }
    expect(id).toBe(7)
    expect(inputs.map(({ dtype, offset, length }) => [dtype, offset, length])).toEqual([
      ['uint8', 0, 3],
      ['float32', 3, 8],
      ['int64', 11, 16],
    ])
  })

  it('a run in 8-bit pixels sends its uint8 feeds as unorm8 float32 inputs and asks for unorm8 outputs', async () => {
    const { invoke, calls } = echoRuntime()
    const session = await NativeSession.create(invoke, new Uint8Array(1))
    const feeds = { a: new NativeTensor('uint8', new Uint8Array([0, 128, 255]), [1, 3]) }
    const out = await session.run(feeds, { unorm8: 2 })
    expect(Array.from(out.out_a!.data as Uint8Array)).toEqual([0, 128, 255])
    expect(calls[1]!.meta).toEqual({
      session: 7,
      unorm8: 2,
      inputs: [{ name: 'a', dtype: 'float32', unorm8: true, dims: [1, 3], offset: 0, length: 3 }],
    })
    await session.run(feeds)
    expect(calls[2]!.meta).toEqual({
      session: 7,
      inputs: [{ name: 'a', dtype: 'uint8', dims: [1, 3], offset: 0, length: 3 }],
    })
  })

  it('refuses float16 before the call, and a tensor cut short', async () => {
    expect(() => new NativeTensor('float16' as never, new Uint16Array(1) as never)).toThrow(
      /float16/,
    )
    const short: NativeInvoke = async (cmd) =>
      cmd === 'native_onnx_load'
        ? loaded(['y'])
        : frame(
            { outputs: [{ name: 'y', dtype: 'float32', dims: [4], offset: 0, length: 16 }] },
            new Uint8Array(8),
          )
    const session = await NativeSession.create(short, new Uint8Array(1))
    await expect(session.run({})).rejects.toThrow(/cut short/)
  })

  it('asks for a GPU provider only, and refuses and releases a CPU session', async () => {
    const { invoke, calls } = echoRuntime()
    await NativeSession.create(invoke, new Uint8Array(1))
    expect(calls[0]!.meta).toEqual({ providers: ['cuda', 'directml', 'coreml'] })
    const cpu: NativeInvoke = async (cmd, bytes, meta) =>
      cmd === 'native_onnx_load'
        ? json({ session: 9, provider: 'cpu', inputs: [], outputs: [] })
        : invoke(cmd, bytes, meta)
    calls.length = 0
    await expect(NativeSession.create(cpu, new Uint8Array(1))).rejects.toThrow(/on the cpu only/)
    expect(calls).toEqual([{ cmd: 'native_onnx_release', meta: { session: 9 } }])
  })

  it('keeps outputs with their session as feeds of later runs, and sends only the rest', async () => {
    const { invoke, calls } = echoRuntime()
    const session = await NativeSession.create(invoke, new Uint8Array(1))
    const a = new NativeTensor('float32', Float32Array.from([1]), [1])
    await session.run({ a }, { keep: { cache: 'step' }, outputs: ['out_b'] })
    expect(calls[1]!.meta).toMatchObject({ keep: { cache: 'step' }, outputs: ['out_b'] })
    const b = new NativeTensor('float32', Float32Array.from([2]), [1])
    const sent: Uint8Array[] = []
    const echo: NativeInvoke = async (cmd, bytes, meta) => {
      if (cmd !== 'native_onnx_run') return invoke(cmd, bytes, meta)
      sent.push(bytes)
      calls.push({ cmd, meta })
      return frame({ outputs: [], ms: 1 })
    }
    await (await NativeSession.create(echo, new Uint8Array(1))).run({ a: session.kept('step'), b })
    expect((calls.at(-1)!.meta as { inputs: unknown }).inputs).toEqual([
      { name: 'a', kept: { session: 7, name: 'step' } },
      { name: 'b', dtype: 'float32', dims: [1], offset: 0, length: 4 },
    ])
    expect(sent.map((bytes) => bytes.length)).toEqual([4])
  })

  it('opens on the processor when asked for it, and says which provider runs', async () => {
    const { invoke, calls } = echoRuntime()
    const cpu: NativeInvoke = async (cmd, bytes, meta) => {
      if (cmd !== 'native_onnx_load') return invoke(cmd, bytes, meta)
      calls.push({ cmd, meta })
      return json({ session: 9, provider: 'cpu', inputs: [], outputs: [] })
    }
    const session = await nativeOrt(cpu, ['cpu']).InferenceSession.create(new Uint8Array(1))
    expect(session.provider).toBe('cpu')
    expect(calls).toEqual([{ cmd: 'native_onnx_load', meta: { providers: ['cpu'] } }])
  })

  it('opens the model again, once, when the app closed its session', async () => {
    const { invoke, calls } = echoRuntime()
    let closed = true
    const evicting: NativeInvoke = async (cmd, bytes, meta) => {
      if (cmd === 'native_onnx_run' && closed) {
        closed = false
        throw new Error('The session is not open.')
      }
      return invoke(cmd, bytes, meta)
    }
    const model = new Uint8Array([4, 2])
    const session = await NativeSession.create(evicting, model)
    const feed = { a: new NativeTensor('float32', Float32Array.from([1]), [1]) }
    expect(Object.keys(await session.run(feed))).toEqual(['out_a'])
    expect(calls.map(({ cmd }) => cmd)).toEqual([
      'native_onnx_load',
      'native_onnx_load',
      'native_onnx_run',
    ])
    // any other failure, or a second closed session in a row, is the caller's
    const failing: NativeInvoke = async (cmd, bytes, meta) =>
      cmd === 'native_onnx_run'
        ? Promise.reject(new Error('CUDA out of memory'))
        : invoke(cmd, bytes, meta)
    await expect((await NativeSession.create(failing, model)).run(feed)).rejects.toThrow(/memory/)
    const gone: NativeInvoke = async (cmd, bytes, meta) =>
      cmd === 'native_onnx_run'
        ? Promise.reject(new Error('The session is not open.'))
        : invoke(cmd, bytes, meta)
    await expect((await NativeSession.create(gone, model)).run(feed)).rejects.toThrow(/not open/)
  })
})

describe('the native runtime first', () => {
  it('falls back to onnxruntime-web when the native runtime fails, and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const tried: string[] = []
    const run = async (backend: string) => {
      tried.push(backend)
      if (backend === 'native') throw new Error('no session')
      return backend
    }
    const noGpu = async () => false
    const native = async () => true
    expect(await withBackend(run, noGpu, native)).toBe('wasm')
    expect(await withBackend(run, noGpu, native)).toBe('wasm')
    expect(tried).toEqual(['native', 'wasm', 'native', 'wasm'])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('never tries native without it, and runs native alone when it works', async () => {
    const tried: string[] = []
    const run = async (backend: string) => (tried.push(backend), backend)
    expect(await withBackend(run, async () => false)).toBe('wasm')
    expect(
      await nativeFirst(
        true,
        async () => 'native',
        async () => 'web',
      ),
    ).toBe('native')
    expect(tried).toEqual(['wasm'])
    expect(runtimeBytes({ folder: '', sizes: {} }, 'native')).toBe(0)
  })
})

describe('the page serves a worker its native calls', () => {
  it('says there is none in a browser', async () => {
    const posted: unknown[] = []
    serveNativeOnnx({ postMessage: (message: unknown) => void posted.push(message) } as Worker)
    await vi.waitFor(() => expect(posted).toEqual([{ type: NATIVE_HELLO, port: null }]))
  })

  /** the page in a desktop app whose ONNX Runtime has `providers` */
  async function inApp(
    providers: string[],
    unorm8?: boolean,
    { keep, cpu }: { keep?: boolean; cpu?: boolean } = {},
  ) {
    vi.resetModules()
    let session = 0
    // the desktop app's native compute (its compute port, platform's native-compute.ts)
    const invoke = vi.fn(async (cmd: string, _bytes?: Uint8Array, _meta?: unknown) =>
      cmd === 'native_onnx_load'
        ? json({ session: ++session, provider: 'cuda', inputs: [], outputs: [] })
        : new Uint8Array([5, 6]),
    )
    vi.doMock('@gladoffice/platform/native-compute', async (load) => ({
      ...(await load<typeof import('@gladoffice/platform/native-compute')>()),
      nativeCaps: async () => ({
        version: 1,
        onnx: { providers, unorm8, keep },
        sheets: false,
        libreoffice: null,
      }),
      invokeNative: invoke,
    }))
    const { serveNativeOnnx: serve } = await import('../src/native-page')
    const posted: { type: string; port: MessagePort | null; unorm8?: boolean }[] = []
    const terminated = vi.fn()
    const worker = {
      postMessage: (message: never) => void posted.push(message),
      terminate: terminated,
    } as unknown as Worker
    serve(worker, { cpu })
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    return { invoke, port: posted[0]!.port, unorm8: posted[0]!.unorm8, worker, terminated }
  }

  it('tells the worker whether the app takes 8-bit pixels, from its caps', async () => {
    expect((await inApp(['cuda', 'cpu'], true)).unorm8).toBe(true)
    // an app before 8-bit runs: its caps have no `unorm8`
    expect((await inApp(['cuda', 'cpu'])).unorm8).toBe(false)
  })

  /** a worker's call through its port */
  const callOn = (port: MessagePort, id: number, cmd: string, meta: unknown = { session: 3 }) =>
    new Promise<{ id: number; bytes?: Uint8Array; error?: string }>((resolve) => {
      port.onmessage = ({ data }) => resolve(data)
      port.postMessage({ id, cmd, bytes: new Uint8Array([1]), meta })
    })

  it('releases the sessions a worker left open when it is terminated or the page goes', async () => {
    // the page's window, whose pagehide the page listens to (Node's globalThis has none)
    const page = new EventTarget()
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page))
    vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page))
    const { invoke, port, worker, terminated } = await inApp(['cuda', 'cpu'])
    for (const id of [1, 2, 3]) await callOn(port!, id, 'native_onnx_load', {})
    await callOn(port!, 4, 'native_onnx_release', { session: 2 })
    const released = () =>
      invoke.mock.calls.filter(([cmd]) => cmd === 'native_onnx_release').map(([, , meta]) => meta)
    expect(released()).toEqual([{ session: 2 }])
    page.dispatchEvent(new Event('pagehide'))
    await vi.waitFor(() =>
      expect(released()).toEqual([{ session: 2 }, { session: 1 }, { session: 3 }]),
    )
    await callOn(port!, 5, 'native_onnx_load', {})
    worker.terminate()
    expect(terminated).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(released().at(-1)).toEqual({ session: 4 }))
    port!.close()
  })

  it('in the desktop app with only the CPU, says there is none', async () => {
    expect((await inApp(['cpu'])).port).toBeNull()
  })

  it('serves a worker that runs on the processor too, unless the app cannot keep values', async () => {
    const { port } = await inApp(['cpu'], true, { keep: true, cpu: true })
    expect(port).not.toBeNull()
    port!.close()
    expect((await inApp(['cuda', 'cpu'], true, { cpu: true })).port).toBeNull()
  })

  it('in the desktop app, hands the worker a port to the ONNX commands only', async () => {
    const { invoke, port: given } = await inApp(['cuda', 'cpu'])
    const port = given!
    const call = (id: number, cmd: string) =>
      new Promise<{ id: number; bytes?: Uint8Array; error?: string }>((resolve) => {
        port.onmessage = ({ data }) => resolve(data)
        port.postMessage({ id, cmd, bytes: new Uint8Array([1]), meta: { session: 3 } })
      })
    expect(await call(1, 'native_onnx_run')).toEqual({ id: 1, bytes: new Uint8Array([5, 6]) })
    expect(invoke).toHaveBeenLastCalledWith('native_onnx_run', new Uint8Array([1]), {
      session: 3,
    })
    expect((await call(2, 'native_sheets_load')).error).toMatch(/not an ONNX command/)
    port.close()
  })
})

describe('a worker calls the page', () => {
  it('hands its tiles to the page without a copy and keeps its model', async () => {
    vi.resetModules()
    vi.stubGlobal('WorkerGlobalScope', { [Symbol.hasInstance]: () => true })
    let hello: (event: unknown) => void = () => {}
    vi.stubGlobal('addEventListener', (_type: string, listener: (event: unknown) => void) => {
      hello = listener
    })
    const { NativeSession: Session, invokeViaPage } = await import('../src/native-onnx')
    const { invoke } = echoRuntime()
    const sent: { cmd: string; transfer: unknown[] }[] = []
    const port = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage(
        call: { id: number; cmd: string; bytes: Uint8Array; meta: unknown },
        transfer = [],
      ) {
        sent.push({ cmd: call.cmd, transfer })
        void invoke(call.cmd, call.bytes, call.meta).then((bytes) =>
          port.onmessage?.({ data: { id: call.id, bytes } }),
        )
      },
    }
    hello({ data: { type: NATIVE_HELLO, port }, stopImmediatePropagation() {} })
    const model = new Uint8Array([1, 2, 3])
    const session = await Session.create(invokeViaPage, model)
    await session.run({ a: new NativeTensor('float32', new Float32Array([1, 2])) })
    expect(sent.map(({ cmd, transfer }) => [cmd, transfer.length])).toEqual([
      ['native_onnx_load', 0],
      ['native_onnx_run', 1],
    ])
    expect(model.byteLength).toBe(3)
  })

  it('hears from the hello whether the app takes 8-bit pixels', async () => {
    for (const unorm8 of [true, undefined]) {
      vi.resetModules()
      vi.stubGlobal('WorkerGlobalScope', { [Symbol.hasInstance]: () => true })
      let hello: (event: unknown) => void = () => {}
      vi.stubGlobal('addEventListener', (_type: string, listener: (event: unknown) => void) => {
        hello = listener
      })
      const { nativeTakesUnorm8 } = await import('../src/native-onnx')
      const port = { postMessage() {} }
      hello({ data: { type: NATIVE_HELLO, port, unorm8 }, stopImmediatePropagation() {} })
      expect(await nativeTakesUnorm8()).toBe(unorm8 === true)
    }
  })
})
