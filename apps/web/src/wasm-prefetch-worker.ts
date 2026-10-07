// SPDX-License-Identifier: Apache-2.0
/// <reference lib="webworker" />
const scope = self as unknown as DedicatedWorkerGlobalScope
scope.addEventListener('message', async ({ data }: MessageEvent<string>) => {
  try {
    const url = new URL(data)
    if (url.origin !== scope.location.origin || !url.pathname.endsWith('.wasm') || url.search)
      return
    const response = await fetch(url, { priority: 'low' } as RequestInit)
    if (!response.ok) return
    if (
      typeof WebAssembly.compileStreaming === 'function' &&
      response.headers.get('content-type')?.includes('application/wasm')
    ) {
      await WebAssembly.compileStreaming(response)
    } else await WebAssembly.compile(await response.arrayBuffer())
    scope.postMessage({ url: url.href, compiled: true })
  } catch {
    /* A speculative compile may fail; the engine retries on demand. */
  }
})
