// SPDX-License-Identifier: Apache-2.0
// The script inside the converter frame (tools/lo-wasm/runtime/runner.js), run in a
// sandbox with a fake parent, network and LibreOffice.
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'

const script = readFileSync(
  new URL('../../../tools/lo-wasm/runtime/runner.js', import.meta.url),
  'utf8',
)
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

it('the converter frame reports download progress as the bytes arrive', async () => {
  const origin = 'https://gladoffice.org'
  const parent = { postMessage: vi.fn() }
  const streams: Record<string, ReadableStreamDefaultController<Uint8Array>> = {}
  const part = (name: string) =>
    new Response(new ReadableStream<Uint8Array>({ start: (c) => void (streams[name] = c) }))
  const listeners: Array<(event: unknown) => void> = []
  const started = vi.fn()
  const sandbox: Record<string, unknown> = {
    location: { origin, pathname: '/convert/writer/runner.html' },
    BroadcastChannel: class {
      postMessage() {}
    },
    addEventListener: (_type: string, listener: (event: unknown) => void) =>
      listeners.push(listener),
    fetch: async (name: string) =>
      name === 'parts.json'
        ? new Response(JSON.stringify({ wasm: ['a.wasm', 'b.wasm'], bytes: 8 }))
        : part(name),
    WebAssembly: { instantiate: async () => ({ instance: {}, module: {} }) },
    // loading soffice.js hands the wasm download to the runner, as Emscripten does
    document: {
      createElement: () => ({}),
      head: {
        append: () =>
          (
            sandbox.Module as { instantiateWasm(imports: object, receive: () => void): void }
          ).instantiateWasm({}, started),
      },
    },
  }
  sandbox.window = Object.assign(sandbox, { parent })
  runInNewContext(script, sandbox)
  const job = { type: 'job', id: 'j1', to: 'docx', filter: 'MS Word 2007 XML', bytes: [1] }
  listeners.forEach((listener) => listener({ origin, source: parent, data: job }))
  await vi.waitFor(() => expect(Object.keys(streams)).toEqual(['a.wasm', 'b.wasm']))
  const download = () =>
    parent.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.phase === 'download')
      .map((message) => message.fraction)

  // two of eight bytes, and no part has finished yet
  streams['a.wasm']!.enqueue(new Uint8Array([1, 2]))
  await vi.waitFor(() => expect(download()).toContain(0.25))
  streams['a.wasm']!.enqueue(new Uint8Array([3, 4]))
  streams['a.wasm']!.close()
  streams['b.wasm']!.enqueue(new Uint8Array([5, 6, 7, 8]))
  streams['b.wasm']!.close()
  await vi.waitFor(() => expect(started).toHaveBeenCalled())
  await settle()
  expect(parent.postMessage).toHaveBeenCalledWith(
    { type: 'progress', id: 'j1', phase: 'start' },
    origin,
    [],
  )
})

it('a job sent while LibreOffice starts reaches it on its message port', async () => {
  const origin = 'https://gladoffice.org'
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
    fetch: async () => new Response(JSON.stringify({ wasm: [], bytes: 0 })),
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
