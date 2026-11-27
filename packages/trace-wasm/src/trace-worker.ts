// SPDX-License-Identifier: Apache-2.0
// Trace image worker: decodes the picture once (long edge capped by Quality) and traces it
// for each settings change, so the dialog stays responsive. Cancel terminates it.
import { findBestSettings } from './autotune'
import { detectKind } from './detect'
import { autoSettings, tracePicture } from './pipeline'
import { QUALITY_EDGE } from './settings'
import type { Request, Response } from './protocol'
import type { Rgba } from './types'
import { loadCore, type Core } from './wasm'

let core: Promise<Core> | undefined
let picture: Rgba | undefined

const getCore = () => (core ??= fetchWasm().then(loadCore))
async function fetchWasm() {
  const response = await fetch(new URL('../generated/trace.wasm', import.meta.url))
  return WebAssembly.compileStreaming(response)
}

async function decode(blob: Blob, longEdge: number) {
  const bitmap = await createImageBitmap(blob)
  const source = { width: bitmap.width, height: bitmap.height }
  const k = Math.min(1, longEdge / Math.max(source.width, source.height))
  const width = Math.max(1, Math.round(source.width * k))
  const height = Math.max(1, Math.round(source.height * k))
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const { data } = context.getImageData(0, 0, width, height)
  return { rgba: { width, height, data }, source }
}

async function handle(request: Request): Promise<Response> {
  switch (request.type) {
    case 'open': {
      const [{ rgba, source }] = await Promise.all([
        decode(request.blob, QUALITY_EDGE[request.quality]),
        getCore(),
      ])
      picture = rgba
      return {
        type: 'opened',
        width: rgba.width,
        height: rgba.height,
        source,
        kind: detectKind(rgba),
        auto: autoSettings(rgba),
      }
    }
    case 'pixels':
      return { type: 'pixels', rgba: picture! }
    case 'trace': {
      const start = performance.now()
      const result = tracePicture(await getCore(), picture!, request.settings, {
        subject: request.subject,
      })
      return { type: 'traced', result, ms: Math.round(performance.now() - start) }
    }
    case 'tune': {
      const traced = await getCore()
      const { settings } = await findBestSettings(
        picture!,
        request.settings,
        async (rgba, settings) => tracePicture(traced, rgba, settings),
      )
      return { type: 'tuned', settings }
    }
  }
}

self.onmessage = async ({ data }: MessageEvent<Request & { id: number }>) => {
  try {
    self.postMessage({ ...(await handle(data)), id: data.id })
  } catch (error) {
    self.postMessage({
      type: 'error',
      id: data.id,
      message: String((error as Error)?.message ?? error),
    })
  }
}
