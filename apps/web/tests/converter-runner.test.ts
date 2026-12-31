// SPDX-License-Identifier: Apache-2.0
// The converter frame (tools/lo-wasm/runtime/runner.js), run against stubs: once
// LibreOffice's wasm is instantiated, the frame keeps no copy of the downloaded bytes
// (about 100 MB per module, for as long as the frame lives).
import { readFileSync } from 'node:fs'
import { setFlagsFromString } from 'node:v8'
import { createContext, runInContext, runInNewContext } from 'node:vm'
import { gzipSync } from 'node:zlib'
import { expect, it } from 'vitest'

setFlagsFromString('--expose_gc')
const gc = runInNewContext('gc') as () => void
const source = readFileSync(
  new URL('../../../tools/lo-wasm/runtime/runner.js', import.meta.url),
  'utf8',
)

it('the converter frame lets the downloaded wasm go once it is instantiated', async () => {
  const origin = 'https://gladoffice.test'
  const parent = { postMessage: () => {} }
  let listener: ((event: unknown) => void) | undefined
  let compiled: WeakRef<object> | undefined
  const piece = gzipSync(new Uint8Array(1 << 20))
  const sandbox: Record<string, unknown> = {
    parent,
    location: { origin, href: `${origin}/` },
    addEventListener: (_type: string, fn: (event: unknown) => void) => (listener = fn),
    fetch: async (name: string) =>
      name === 'parts.json'
        ? Response.json({ wasm: ['wasm.0.gz'], data: ['data.0.gz'], bytes: piece.length * 2 })
        : new Response(piece),
    document: { createElement: () => ({}), head: { append: () => {} } },
    WebAssembly: {
      instantiate: async (bytes: Uint8Array) => {
        compiled = new WeakRef(bytes)
        return { instance: {}, module: {} }
      },
    },
    Response,
    URL,
    TransformStream,
    DecompressionStream,
    Date,
  }
  sandbox.window = sandbox
  createContext(sandbox)
  runInContext(source, sandbox)
  listener!({
    origin,
    source: parent,
    data: { type: 'job', id: '1', to: 'docx', bytes: new Uint8Array(1) },
  })
  while (!sandbox.Module) await new Promise((resolve) => setTimeout(resolve, 5))
  const module = sandbox.Module as {
    instantiateWasm: (imports: object, receive: (instance: object) => void) => object
  }
  await new Promise<void>((resolve) => module.instantiateWasm({}, () => resolve()))
  for (let i = 0; i < 5 && compiled!.deref(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    gc()
  }
  expect(compiled!.deref()).toBeUndefined()
})
