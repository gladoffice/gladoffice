// SPDX-License-Identifier: Apache-2.0
/**
 * AI Upscale & Enhance's dialog (docs/spec/image-editor.md, AI Upscale & Enhance): an editor opens it with
 * a layer's pixels and gets back the model's result and the scale chosen, or null when the
 * person closes or cancels it; it applies the result through its own undoable change. The
 * dialog, its strings, the worker and the model all load on use.
 */
import type { Pixels } from './colour'

export type UpscaleScale = 1 | 2 | 4

export interface UpscaleOptions {
  /** the layer's pixels (the model sees the colours only) */
  pixels: Pixels
  /** the UI language, read again when it changes (a reactive getter keeps the dialog live) */
  lang: () => string
  /** the editor's largest side: a choice whose result is above it is disabled */
  maxSide: number
  /** where the dialog mounts; document.body by default */
  target?: HTMLElement
  /** closes the dialog as cancelled (the editor moved on) */
  signal?: AbortSignal
}

export interface UpscaleResult {
  scale: UpscaleScale
  /** the whole layer upscaled (or enhanced at the same size), alpha 255 */
  pixels: Pixels
}

/** Open AI Upscale & Enhance; resolves with the result on Apply, null on Close, Cancel or abort. */
export async function openUpscale(options: UpscaleOptions): Promise<UpscaleResult | null> {
  if (options.signal?.aborted) return null
  const [{ mount, unmount }, { default: Dialog }] = await Promise.all([
    import('svelte'),
    import('./UpscaleDialog.svelte'),
  ])
  if (options.signal?.aborted) return null
  return new Promise((resolve) => {
    let app: ReturnType<typeof mount> | null = null
    const finish = (result: UpscaleResult | null) => {
      options.signal?.removeEventListener('abort', abort)
      if (app) void unmount(app)
      app = null
      resolve(result)
    }
    const abort = () => finish(null)
    options.signal?.addEventListener('abort', abort)
    app = mount(Dialog, {
      target: options.target ?? document.body,
      props: {
        pixels: options.pixels,
        lang: options.lang,
        maxSide: options.maxSide,
        onDone: finish,
      },
    })
  })
}
