// SPDX-License-Identifier: Apache-2.0
/**
 * `fetch`, given up once the server has sent nothing for `silence` ms: the browser itself
 * waits without end on a line that was lost. A slow file that keeps coming is not cut off
 * (docs/spec/fonts.md, Late fonts).
 */
export async function fetchLive(url: string | URL, silence = 15_000): Promise<Response> {
  const stop = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const quiet = () => clearTimeout(timer)
  const heard = () => {
    quiet()
    timer = setTimeout(() => stop.abort(), silence)
  }
  heard()
  const response = await fetch(url, { signal: stop.signal }).finally(quiet)
  if (!response.body) return response
  heard()
  const watch = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, out) {
      heard()
      out.enqueue(chunk)
    },
    flush: quiet,
  })
  return new Response(response.body.pipeThrough(watch), response)
}
