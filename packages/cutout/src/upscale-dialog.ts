// SPDX-License-Identifier: Apache-2.0
/**
 * The dialog of the tiled models (docs/spec/image-editor.md, Smart Upscale & Enhance and Smart
 * Denoise): an editor opens it with a layer's pixels and gets back the choice and the job's
 * estimated time on this device, or null when the person closes or cancels it; the editor then
 * runs the job (`./upscale`) in the background and applies its result through its own undoable
 * change. Colorize (docs/spec/image-editor.md, Colorize) uses the same dialog; its one run of the
 * model is the preview, and the editor applies its answer at once. The dialog, its strings, the
 * worker and the model all load on use.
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
  /** the editor's largest picture in pixels, likewise */
  maxArea?: number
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

export interface ColorizeResult {
  /** the colour strength, 0–150 % */
  strength: number
  /** the model's a*b* for the layer (`colorizeMerge` in `./colorize-client` applies it) */
  ab: Float32Array
}

async function openDialog<T>(
  options: DialogOptions,
  props: { kind: 'upscale' | 'denoise' | 'colorize'; maxSide?: number; maxArea?: number },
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
        onDone: (result: unknown) => finish(result as T | null),
      },
    })
  })
}

/** Open Smart Upscale & Enhance; resolves with the result on Apply, null on Close, Cancel or abort. */
export function openUpscale(options: UpscaleOptions): Promise<UpscaleResult | null> {
  const { maxSide, maxArea } = options
  return openDialog(options, {
    kind: 'upscale',
    ...(maxSide === undefined ? {} : { maxSide }),
    ...(maxArea === undefined ? {} : { maxArea }),
  })
}

/** Open Smart Denoise; resolves with the result on Apply, null on Close, Cancel or abort. */
export function openDenoise(options: DialogOptions): Promise<DenoiseResult | null> {
  return openDialog(options, { kind: 'denoise' })
}

/**
 * Open Colorize: the model runs once, on the whole layer, as the dialog opens; resolves with the
 * strength and the model's answer on Apply (the editor applies it at once), null otherwise.
 */
export function openColorize(options: DialogOptions): Promise<ColorizeResult | null> {
  return openDialog(options, { kind: 'colorize' })
}
