// SPDX-License-Identifier: Apache-2.0
/// <reference lib="webworker" />
const scope = self as unknown as DedicatedWorkerGlobalScope
// Answers once per job, compiled or not, so the page can close an idle worker.
scope.addEventListener('message', async ({ data }: MessageEvent<string>) => {
  let compiled = false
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
    compiled = true
  } catch {
    /* A speculative compile may fail; the engine retries on demand. */
  } finally {
    scope.postMessage({ url: data, compiled })
  }
})
