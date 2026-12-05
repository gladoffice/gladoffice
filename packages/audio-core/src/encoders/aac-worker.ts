// SPDX-License-Identifier: Apache-2.0
/**
 * The bundled AAC encoder off the page (`aac-fallback.ts`): one encoder per Worker. Messages
 * are handled in order: `open` (answered with the stream's constants), then `pcm` chunks
 * (each answered with the access units ready), then `flush` (answered with the last units and
 * `end`). Terminating the Worker cancels the encoding.
 */
import {
  aacModule,
  createAacStream,
  type AacInfo,
  type AacSettings,
  type AacStream,
} from './fdk-aac'

export type ToAacWorker = { open: AacSettings } | { pcm: Float32Array } | { flush: true }
export type FromAacWorker =
  { ready: AacInfo } | { units: Uint8Array[]; end?: true } | { error: string }

let stream: AacStream | null = null
let queue: Promise<void> = Promise.resolve()

async function handle(message: ToAacWorker): Promise<FromAacWorker> {
  if ('open' in message) {
    stream = await createAacStream(await aacModule(), message.open)
    const { frameLength, delay, asc } = stream
    return { ready: { frameLength, delay, asc } }
  }
  if (!stream) throw new Error('The AAC encoder is not open.')
  if ('pcm' in message) return { units: stream.encode(message.pcm) }
  return { units: stream.flush(), end: true }
}

addEventListener('message', (event: MessageEvent<ToAacWorker>) => {
  queue = queue.then(async () => {
    try {
      const answer = await handle(event.data)
      const transfer = 'units' in answer ? answer.units.map((u) => u.buffer as ArrayBuffer) : []
      postMessage(answer, { transfer })
    } catch (error) {
      postMessage({ error: error instanceof Error ? error.message : String(error) })
    }
  })
})
