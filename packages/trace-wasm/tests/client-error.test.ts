// SPDX-License-Identifier: Apache-2.0
// Trace image whose worker cannot load (docs/spec/svg-editor.md, Trace image).
import { afterEach, expect, it, vi } from 'vitest'

class DeadWorker {
  static errorAfter = 0
  onmessage: unknown = null
  onerror: ((e: { message: string }) => void) | null = null
  constructor() {
    setTimeout(() => this.onerror?.({ message: '' }), DeadWorker.errorAfter)
  }
  postMessage() {}
  terminate() {}
}
/** a picture whose header the page reads in `ms` */
const image = (ms: number) =>
  class {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    naturalWidth = 100
    naturalHeight = 100
    set src(_: string) {
      setTimeout(() => this.onload?.(), ms)
    }
  }
afterEach(() => vi.unstubAllGlobals())

async function open(errorAfter: number, pictureAfter: number) {
  DeadWorker.errorAfter = errorAfter
  vi.stubGlobal('Worker', DeadWorker)
  vi.stubGlobal('Image', image(pictureAfter))
  const { TraceClient } = await import('../src/client')
  const client = new TraceClient()
  return Promise.race([
    client.open(new Blob(['x']), 'balanced' as never).then(
      () => 'opened',
      (e: Error) => `rejected: ${e.message}`,
    ),
    new Promise<string>((r) => setTimeout(() => r('still waiting'), 2000)),
  ])
}

it.each([
  ['after', 60, 5],
  ['before', 5, 60],
])(
  'a trace worker that cannot load is told %s the first request',
  async (_when, error, picture) => {
    expect(await open(error, picture)).toMatch(/^rejected/)
  },
)
