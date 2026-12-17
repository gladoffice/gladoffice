// SPDX-License-Identifier: Apache-2.0
// The script inside the converter frame (tools/lo-wasm/runtime/runner.js), run in a
// sandbox with a fake parent, network and LibreOffice.
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { gzipSync } from 'node:zlib'
import { expect, it, vi } from 'vitest'

const script = readFileSync(
  new URL('../../../tools/lo-wasm/runtime/runner.js', import.meta.url),
  'utf8',
)
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** the browser's stream classes, which a fresh context lacks */
const streams = { TransformStream, DecompressionStream, Response }
const pack = (bytes: number[]) => new Uint8Array(gzipSync(Uint8Array.from(bytes)))

/**
 * A converter frame whose network answers `files` (packed pieces, each a stream the test
 * feeds) and whose soffice.js, once loaded, asks for the data file and then the wasm.
 */
function frameWith(
  parts: object,
  files: Record<string, Uint8Array | 404>,
  headers: Record<string, string> = {},
) {
  const origin = 'https://gladoffice.com'
  const parent = { postMessage: vi.fn() }
  const controllers: Record<string, ReadableStreamDefaultController<Uint8Array>> = {}
  const listeners: Array<(event: unknown) => void> = []
  const loaded = vi.fn()
  const started = vi.fn()
  const compiled = vi.fn(async (_bytes: Uint8Array) => ({ instance: {}, module: {} }))
  const sandbox: Record<string, unknown> = {
    ...streams,
    location: { origin, pathname: '/convert/writer/runner.html' },
    addEventListener: (_type: string, listener: (event: unknown) => void) =>
      listeners.push(listener),
    fetch: async (name: string) => {
      if (name === 'parts.json') return new Response(JSON.stringify(parts))
      if (files[name] === 404) return new Response('', { status: 404 })
      return new Response(
        new ReadableStream<Uint8Array>({ start: (c) => void (controllers[name] = c) }),
        { headers },
      )
    },
    WebAssembly: { instantiate: compiled },
    // loading soffice.js: Emscripten takes the data file, then hands the wasm download over
    document: {
      createElement: () => ({}),
      head: {
        append: () => {
          const module = sandbox.Module as {
            getPreloadedPackage(name: string, size: number): ArrayBuffer
            instantiateWasm(imports: object, receive: () => void): void
          }
          loaded(new Uint8Array(module.getPreloadedPackage('soffice.data', 0)))
          module.instantiateWasm({}, started)
        },
      },
    },
  }
  sandbox.window = Object.assign(sandbox, { parent })
  runInNewContext(script, sandbox)
  const job = { type: 'job', id: 'j1', to: 'docx', filter: 'MS Word 2007 XML', bytes: [1] }
  listeners.forEach((listener) => listener({ origin, source: parent, data: job }))
  /** sends a piece's bytes, `from` up to `to`, and ends it when `to` is its end */
  const feed = (name: string, from = 0, to?: number) => {
    const bytes = files[name] as Uint8Array
    controllers[name]!.enqueue(bytes.slice(from, to))
    if (to === undefined || to >= bytes.length) controllers[name]!.close()
  }
  const messages = () => parent.postMessage.mock.calls.map(([message]) => message)
  return { controllers, feed, messages, loaded, started, compiled, parent, origin }
}

it('the converter frame reports download progress as the bytes arrive', async () => {
  const files = { 'wasm.0.a.gz': pack([1, 2, 3]), 'data.0.b.gz': pack([9]) }
  const bytes = files['wasm.0.a.gz'].length + files['data.0.b.gz'].length
  const frame = frameWith({ wasm: ['wasm.0.a.gz'], data: ['data.0.b.gz'], bytes }, files)
  await vi.waitFor(() =>
    expect(Object.keys(frame.controllers).sort()).toEqual(['data.0.b.gz', 'wasm.0.a.gz']),
  )
  const download = () =>
    frame
      .messages()
      .filter((message) => message.phase === 'download')
      .map((message) => message.fraction)
  // the first ten packed bytes, and no piece has finished yet
  frame.feed('wasm.0.a.gz', 0, 10)
  await vi.waitFor(() => expect(download()).toContain(10 / bytes))
  frame.feed('wasm.0.a.gz', 10)
  frame.feed('data.0.b.gz')
  await vi.waitFor(() => expect(frame.started).toHaveBeenCalled())
  await settle()
  expect(frame.parent.postMessage).toHaveBeenCalledWith(
    { type: 'progress', id: 'j1', phase: 'start' },
    frame.origin,
    [],
  )
})

it('the converter frame joins its unpacked pieces in order, the data before LibreOffice starts', async () => {
  const files = {
    'wasm.0.a.gz': pack([1, 2]),
    'wasm.1.b.gz': pack([3, 4, 5]),
    'data.0.c.gz': pack([6]),
    'data.1.d.gz': pack([7, 8]),
  }
  const frame = frameWith(
    {
      wasm: ['wasm.0.a.gz', 'wasm.1.b.gz'],
      data: ['data.0.c.gz', 'data.1.d.gz'],
      bytes: Object.values(files).reduce((sum, piece) => sum + piece.length, 0),
    },
    files,
  )
  await vi.waitFor(() => expect(Object.keys(frame.controllers)).toHaveLength(4))
  // the later pieces arrive first; the data file is whole before soffice.js loads
  frame.feed('data.1.d.gz')
  frame.feed('wasm.1.b.gz')
  await settle()
  expect(frame.loaded).not.toHaveBeenCalled()
  frame.feed('data.0.c.gz')
  await vi.waitFor(() => expect(frame.loaded).toHaveBeenCalledWith(new Uint8Array([6, 7, 8])))
  // LibreOffice waits for the wasm, which compiles once whole
  await settle()
  expect(frame.compiled).not.toHaveBeenCalled()
  frame.feed('wasm.0.a.gz')
  await vi.waitFor(() => expect(frame.started).toHaveBeenCalled())
  // (a Uint8Array of the frame's realm)
  expect(Array.from(frame.compiled.mock.calls[0]![0])).toEqual([1, 2, 3, 4, 5])
})

it('a piece the browser already unpacked (Content-Encoding: gzip) is used as it is', async () => {
  const files = { 'wasm.0.a.gz': new Uint8Array([1, 2]), 'data.0.b.gz': new Uint8Array([3]) }
  const frame = frameWith({ wasm: ['wasm.0.a.gz'], data: ['data.0.b.gz'], bytes: 2 }, files, {
    'Content-Encoding': 'gzip',
  })
  await vi.waitFor(() => expect(Object.keys(frame.controllers)).toHaveLength(2))
  frame.feed('data.0.b.gz')
  frame.feed('wasm.0.a.gz')
  await vi.waitFor(() => expect(frame.started).toHaveBeenCalled())
  expect(frame.loaded).toHaveBeenCalledWith(new Uint8Array([3]))
  expect(Array.from(frame.compiled.mock.calls[0]![0])).toEqual([1, 2])
  // more bytes than the packed total never report past the whole
  expect(
    frame
      .messages()
      .filter((message) => message.phase === 'download')
      .every((message) => message.fraction <= 1),
  ).toBe(true)
})

it('a piece that fails to download fails the job', async () => {
  const files = { 'wasm.0.a.gz': pack([1]), 'data.0.b.gz': 404 as const }
  const frame = frameWith({ wasm: ['wasm.0.a.gz'], data: ['data.0.b.gz'], bytes: 30 }, files)
  await vi.waitFor(() =>
    expect(frame.messages()).toContainEqual({
      type: 'error',
      id: 'j1',
      message: 'Error: data.0.b.gz: 404',
    }),
  )
  expect(frame.loaded).not.toHaveBeenCalled()
})

it('a job sent while LibreOffice starts reaches it on its message port', async () => {
  const origin = 'https://gladoffice.com'
  const parent = { postMessage: vi.fn() }
  const listeners: Array<(event: unknown) => void> = []
  // LibreOffice's end of the port: what the frame hands its main thread
  const port = { postMessage: vi.fn() }
  let openPort!: (value: typeof port) => void
  const files: Record<string, Uint8Array> = {}
  const sandbox: Record<string, unknown> = {
    location: { origin, pathname: '/convert/calc/runner.html' },
    addEventListener: (_type: string, listener: (event: unknown) => void) =>
      listeners.push(listener),
    ...streams,
    fetch: async () => new Response(JSON.stringify({ wasm: [], data: [], bytes: 0 })),
    WebAssembly: { instantiate: async () => ({ instance: {}, module: {} }) },
    FS: {
      writeFile: (path: string, bytes: Uint8Array) => void (files[path] = bytes),
      readFile: (path: string) => files[path] ?? new Uint8Array([7]),
      unlink: (path: string) => void delete files[path],
    },
    // soffice.js: LibreOffice starts, and opens the port only once its scripts run
    document: {
      createElement: () => ({}),
      head: {
        append(script: { onload?: () => void }) {
          const module = sandbox.Module as { uno_main?: Promise<typeof port> }
          module.uno_main = new Promise((resolve) => (openPort = resolve))
          script.onload?.()
        },
      },
    },
  }
  sandbox.window = Object.assign(sandbox, { parent })
  runInNewContext(script, sandbox)
  const send = (data: object) =>
    listeners.forEach((listener) => listener({ origin, source: parent, data }))
  const filter = 'Calc MS Excel 2007 XML'
  send({ type: 'job', id: 'j1', to: 'xlsx', filter, bytes: new Uint8Array([1]) })
  await vi.waitFor(() => expect(openPort).toBeDefined())
  await settle()
  expect(port.postMessage).not.toHaveBeenCalled()
  openPort(port)
  await vi.waitFor(() =>
    expect(port.postMessage).toHaveBeenCalledWith({ job: 'j1', to: 'xlsx', filter }),
  )
  // LibreOffice reports through its output; the frame answers the parent
  const print = (sandbox.Module as { print(line: string): void }).print
  print('LOWA-DONE j1')
  expect(parent.postMessage).toHaveBeenCalledWith(
    { type: 'done', id: 'j1', bytes: new Uint8Array([7]) },
    origin,
    expect.anything(),
  )
  // the next job goes the same way, to the LibreOffice already running
  send({ type: 'job', id: 'j2', to: 'ods', filter: 'calc8', bytes: new Uint8Array([2]) })
  expect(files['/tmp/in-j2']).toEqual(new Uint8Array([2]))
  expect(port.postMessage).toHaveBeenLastCalledWith({ job: 'j2', to: 'ods', filter: 'calc8' })
})

it("LibreOffice's main thread converts each job from its message port", async () => {
  const source = readFileSync(
    new URL('../../../tools/lo-wasm/runtime/convert.js', import.meta.url),
    'utf8',
  )
  const port: { onmessage: ((event: { data: unknown }) => void) | null } = { onmessage: null }
  const ccall = vi.fn(() => '')
  const postMessage = vi.fn()
  const Module = { uno_init: Promise.resolve(), uno_mainPort: port, ccall }
  runInNewContext(source, { Module, postMessage })
  await settle()
  expect(port.onmessage).toBeTypeOf('function')
  port.onmessage!({ data: { job: 'j1', to: 'xlsx', filter: 'Calc MS Excel 2007 XML' } })
  expect(ccall).toHaveBeenCalledWith(
    'gladoffice_convert',
    'string',
    ['string', 'string', 'string'],
    ['file:///tmp/in-j1', 'file:///tmp/out-j1.xlsx', 'Calc MS Excel 2007 XML'],
  )
  expect(postMessage).toHaveBeenLastCalledWith({
    cmd: 'callHandler',
    handler: 'print',
    args: ['LOWA-DONE j1'],
  })
})

it('a native conversion error reaches the frame and the next job still runs', async () => {
  const source = readFileSync(
    new URL('../../../tools/lo-wasm/runtime/convert.js', import.meta.url),
    'utf8',
  )
  const port: { onmessage: ((event: { data: unknown }) => void) | null } = { onmessage: null }
  const ccall = vi.fn().mockReturnValueOnce('Unknown export filter').mockReturnValueOnce('')
  const postMessage = vi.fn()
  runInNewContext(source, {
    Module: { uno_init: Promise.resolve(), uno_mainPort: port, ccall },
    postMessage,
  })
  await settle()
  port.onmessage!({ data: { job: 'bad', to: 'docx', filter: 'invalid' } })
  port.onmessage!({ data: { job: 'good', to: 'docx', filter: 'MS Word 2007 XML' } })
  expect(postMessage.mock.calls.map(([message]) => message.args[0])).toEqual([
    'LOWA-FAIL bad Unknown export filter',
    'LOWA-DONE good',
  ])
})

/** A converter frame whose soffice.js loads at once: `opened` is LibreOffice's port promise. */
function startedFrame(opened: Promise<{ postMessage(message: unknown): void }>, fs: object) {
  const origin = 'https://gladoffice.com'
  const parent = { postMessage: vi.fn() }
  const listeners: Array<(event: unknown) => void> = []
  const sandbox: Record<string, unknown> = {
    location: { origin, pathname: '/convert/calc/runner.html' },
    addEventListener: (_type: string, listener: (event: unknown) => void) =>
      listeners.push(listener),
    ...streams,
    fetch: async () => new Response(JSON.stringify({ wasm: [], data: [], bytes: 0 })),
    WebAssembly: { instantiate: async () => ({ instance: {}, module: {} }) },
    FS: fs,
    document: {
      createElement: () => ({}),
      head: {
        append(script: { onload?: () => void }) {
          ;(sandbox.Module as { uno_main?: unknown }).uno_main = opened
          script.onload?.()
        },
      },
    },
  }
  sandbox.window = Object.assign(sandbox, { parent })
  runInNewContext(script, sandbox)
  const send = (data: object) =>
    listeners.forEach((listener) => listener({ origin, source: parent, data }))
  const errors = () =>
    parent.postMessage.mock.calls.map(([message]) => message).filter((m) => m.type === 'error')
  return { send, errors, sandbox }
}

it('a LibreOffice whose scripts never open their port fails the job at once', async () => {
  const frame = startedFrame(Promise.reject(new Error('uno_main failed')), {})
  frame.send({ type: 'job', id: 'j1', to: 'xlsx', filter: 'x', bytes: new Uint8Array([1]) })
  await vi.waitFor(() =>
    expect(frame.errors()).toEqual([
      { type: 'error', id: 'j1', message: 'Error: uno_main failed' },
    ]),
  )
})

it('a document the frame cannot hand to LibreOffice fails its job at once', async () => {
  const port = { postMessage: vi.fn() }
  const writeFile = vi.fn((path: string) => {
    if (path === '/tmp/in-j2') throw new Error('out of memory')
  })
  const fs = { writeFile, readFile: () => new Uint8Array([7]), unlink: () => {} }
  const frame = startedFrame(Promise.resolve(port), fs)
  frame.send({ type: 'job', id: 'j1', to: 'xlsx', filter: 'x', bytes: new Uint8Array([1]) })
  await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalledOnce())
  ;(frame.sandbox.Module as { print(line: string): void }).print('LOWA-DONE j1')
  frame.send({ type: 'job', id: 'j2', to: 'xlsx', filter: 'x', bytes: new Uint8Array([2]) })
  expect(frame.errors()).toEqual([{ type: 'error', id: 'j2', message: 'Error: out of memory' }])
  expect(port.postMessage).toHaveBeenCalledOnce()
})

it("LibreOffice starts with the desktop app's profile seed: no macros, no outside links", async () => {
  const files: Record<string, unknown> = {}
  const fs = {
    mkdirTree: vi.fn(),
    writeFile: (path: string, data: unknown) => void (files[path] = data),
  }
  const frame = startedFrame(new Promise(() => {}), fs)
  frame.send({ type: 'job', id: 'j1', to: 'xlsx', filter: 'x', bytes: new Uint8Array([1]) })
  await vi.waitFor(() => expect(frame.sandbox.Module).toBeDefined())
  for (const run of (frame.sandbox.Module as { preRun: Array<() => void> }).preRun) run()
  // bootstraprc puts the profile at $ORIGIN/.. of /instdir/program
  expect(fs.mkdirTree).toHaveBeenCalledWith('/instdir/user')
  const native = readFileSync(
    new URL('../../../apps/desktop/native/core/src/native/libreoffice.rs', import.meta.url),
    'utf8',
  )
  const seed = /const PROFILE_SETTINGS: &str = r#"([\s\S]*?)"#;/.exec(native)![1]
  expect(seed).toContain('BlockUntrustedRefererLinks')
  expect(files['/instdir/user/registrymodifications.xcu']).toBe(seed)
  expect(files['/tmp/in-j1']).toEqual(new Uint8Array([1]))
})
