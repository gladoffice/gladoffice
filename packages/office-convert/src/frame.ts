// SPDX-License-Identifier: Apache-2.0
/**
 * The runner the app uses: each conversion in a hidden same-origin frame
 * (`convert/<module>/runner.html`, tools/lo-wasm/runtime). The site is cross-origin
 * isolated (docs/HANDOVER.md §4.13), so the frame can run LibreOffice's threads; a fresh
 * frame per file keeps a failed conversion from leaving anything behind.
 */
import type { ConvertOptions, ConvertResult, Runner } from './index'

type FromFrame =
  | { type: 'ready' }
  | { type: 'progress'; phase: 'download' | 'start' | 'convert'; fraction?: number }
  | { type: 'done'; bytes: Uint8Array }
  | { type: 'error'; message: string }

/** No answer in this long and the frame is given up (a first run downloads ~25 MB). */
const TIMEOUT_MS = 180_000

export function frameRunner(): Runner {
  return {
    run(_module, base, job, options: ConvertOptions) {
      return new Promise<ConvertResult>((resolve, reject) => {
        const frame = document.createElement('iframe')
        frame.hidden = true
        frame.setAttribute('aria-hidden', 'true')
        frame.tabIndex = -1
        frame.src = new URL('runner.html', base).href
        const end = () => {
          clearTimeout(timer)
          removeEventListener('message', onMessage)
          options.signal?.removeEventListener('abort', onAbort)
          frame.remove()
        }
        const fail = (error: Error) => {
          end()
          reject(error)
        }
        const onAbort = () => fail(new DOMException('The conversion was cancelled.', 'AbortError'))
        const timer = setTimeout(() => fail(new Error('The conversion took too long.')), TIMEOUT_MS)
        const onMessage = (event: MessageEvent<FromFrame>) => {
          if (event.source !== frame.contentWindow || event.origin !== location.origin) return
          const data = event.data
          if (data.type === 'ready') {
            const bytes = job.bytes.slice()
            frame.contentWindow!.postMessage({ type: 'job', bytes, to: job.to }, location.origin, [
              bytes.buffer,
            ])
          } else if (data.type === 'progress') options.onProgress?.(data.phase, data.fraction)
          else if (data.type === 'done') {
            end()
            resolve({ bytes: data.bytes, format: job.to, warnings: [] })
          } else if (data.type === 'error') fail(new Error(data.message))
        }
        if (options.signal?.aborted) return onAbort()
        options.signal?.addEventListener('abort', onAbort)
        addEventListener('message', onMessage)
        document.body.append(frame)
      })
    },
  }
}
