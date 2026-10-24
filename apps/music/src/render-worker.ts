// SPDX-License-Identifier: Apache-2.0
/**
 * The music editor's render Worker (docs/spec/music.md, Transport): keeps a
 * `MusicRenderer`, so an edit renders only the track × bar segments it changed.
 */
// the engine alone, without the op and file schemas (zod)
import { MusicRenderer } from '@gladoffice/music-core/engine'
import type { MusicDoc } from '@gladoffice/music-core'

export interface RenderRequest {
  id: number
  doc: MusicDoc
}
export type RenderReply =
  | { id: number; error: string }
  | {
      id: number
      left: Float32Array
      right: Float32Array
      sampleRate: number
      ms: number
      rendered: number
      full: boolean
    }

const renderer = new MusicRenderer()
let latest = 0
let pending: RenderRequest | null = null
let busy = false

function run(): void {
  if (busy || !pending) return
  const request = pending
  pending = null
  busy = true
  try {
    const result = renderer.update(request.doc)
    const reply: RenderReply = {
      id: request.id,
      left: result.left,
      right: result.right,
      sampleRate: result.sampleRate,
      ms: result.stats.ms,
      rendered: result.stats.rendered,
      full: result.stats.full,
    }
    postMessage(reply, { transfer: [result.left.buffer, result.right.buffer] })
  } catch (error) {
    postMessage({
      id: request.id,
      error: error instanceof Error ? error.message : String(error),
    } satisfies RenderReply)
  } finally {
    busy = false
    // only the latest request matters: older ones are dropped
    setTimeout(run, 0)
  }
}

addEventListener('message', (event: MessageEvent<RenderRequest>) => {
  if (event.data.id < latest) return
  latest = event.data.id
  pending = event.data
  run()
})
