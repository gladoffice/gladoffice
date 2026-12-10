// SPDX-License-Identifier: Apache-2.0
/**
 * The dialog of the tiled models (docs/spec/image-editor.md, Smart Upscale & Enhance and Smart
 * Denoise): an editor opens it with a layer's pixels and gets back the choice and the job's
 * estimated time on this device, or null when the person closes or cancels it; the editor then
 * runs the job (`./upscale`) in the background and applies its result through its own undoable
 * change. The dialog, its strings, the worker and the model all load on use.
 */
import type { Pixels } from './colour'

export type UpscaleScale = 1 | 2 | 4

interface DialogOptions {
  /** the layer's pixels (the model sees the colours only) */
  pixels: Pixels
  /** the UI language, read again when it changes (a reactive getter keeps the dialog live) */
  lang: () => string
  /** where the dialog mounts; document.body by default */
  target?: HTMLElement
  /** closes the dialog as cancelled (the editor moved on) */
  signal?: AbortSignal
}

export interface UpscaleOptions extends DialogOptions {
  /** the editor's largest side: a choice whose result is above it is disabled */
  maxSide: number
}

export interface UpscaleResult {
  scale: UpscaleScale
  /** the whole job's time on this device, from the preview's (ms) */
  estimateMs: number
}

export interface DenoiseResult {
  /** the share of the layer mixed back over the model's output, 0–100 */
  keepGrain: number
  /** the whole job's time on this device, from the preview's (ms) */
  estimateMs: number
}

async function openDialog<T>(
  options: DialogOptions,
  props: { kind: 'upscale' | 'denoise'; maxSide?: number },
): Promise<T | null> {
  if (options.signal?.aborted) return null
  const [{ mount, unmount }, { default: Dialog }] = await Promise.all([
    import('svelte'),
    import('./UpscaleDialog.svelte'),
  ])
  if (options.signal?.aborted) return null
  return new Promise((resolve) => {
    let app: ReturnType<typeof mount> | null = null
    const finish = (result: T | null) => {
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
        ...props,
        onDone: (result) => finish(result as T | null),
      },
    })
  })
}

/** Open Smart Upscale & Enhance; resolves with the result on Apply, null on Close, Cancel or abort. */
export function openUpscale(options: UpscaleOptions): Promise<UpscaleResult | null> {
  return openDialog(options, { kind: 'upscale', maxSide: options.maxSide })
}

/** Open Smart Denoise; resolves with the result on Apply, null on Close, Cancel or abort. */
export function openDenoise(options: DialogOptions): Promise<DenoiseResult | null> {
  return openDialog(options, { kind: 'denoise' })
}
