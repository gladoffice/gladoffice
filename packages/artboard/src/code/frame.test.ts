// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/code-layer.md, 2: the code page's window starts the worker and keeps nothing
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startWorker } from './frame'
import { codeSrc } from './model'
import type { CodeInit } from './protocol'

const INIT: CodeInit = {
  script: 'glad.render = () => {}',
  runtime: 'canvas2d',
  params: {},
  seed: 1,
  width: 100,
  height: 50,
  pixelRatio: 1,
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('the code page', () => {
  it('the page gives the worker only the init, the port and the offscreen canvas', async () => {
    const offscreen = { offscreen: true }
    HTMLCanvasElement.prototype.transferControlToOffscreen = function () {
      return offscreen as unknown as OffscreenCanvas
    }
    const urls: string[] = []
    const posted: unknown[][] = []
    const worker = {
      postMessage: (...args: unknown[]) => posted.push(args),
    } as unknown as Worker
    const { port1, port2 } = new MessageChannel()
    try {
      startWorker(INIT, port1, 'self.started = true', document, (url) => {
        urls.push(url)
        return worker
      })
    } finally {
      port1.close()
      port2.close()
      // jsdom has none of its own
      delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).transferControlToOffscreen
    }
    // a data: script, so it inherits the page's policy (WebKit refuses a blob: worker here)
    expect(urls).toEqual([codeSrc('self.started = true')])
    expect(posted).toEqual([[{ init: INIT, port: port1, canvas: offscreen }, [port1, offscreen]]])
    // the page listens to nothing the worker says
    expect(worker.onmessage).toBeUndefined()
    expect(document.querySelectorAll('canvas')).toHaveLength(1)
    expect(document.scripts).toHaveLength(0)
  })
})
