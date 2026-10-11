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
