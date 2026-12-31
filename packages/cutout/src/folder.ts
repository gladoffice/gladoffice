// SPDX-License-Identifier: Apache-2.0
/**
 * The page's URLs of the AI models' folders (docs/spec/architecture.md, Heavy files on use),
 * absolute and ending in `/`: the models' versioned folder (`cutout/<hash>/`: Remove
 * Background's U²-Net and the image editor's AI fill and Smart Upscale & Enhance models) and the one onnxruntime-web
 * runtime's folder (`ort/<hash>/`, `@gladoffice/heavy-files/ort`).
 */

/** Remove Background's cut-out model in the models' folder: U²-Net small, fp16 (docs/spec/editors.md) */
export const MODEL_FILE = 'u2netp_fp16.onnx'

/** the image editor's AI fill model in the models' folder: MI-GAN 512 (Places2), fp16 (docs/spec/image-editor.md) */
export const INPAINT_MODEL_FILE = 'migan_pipeline_fp16.onnx'

/** the image editor's Smart Upscale & Enhance model in the models' folder: Real-ESRGAN general x4v3, fp16 (docs/spec/image-editor.md) */
export const UPSCALE_MODEL_FILE = 'realesr-general-x4v3_fp16.onnx'

/** the image editor's Colorize model in the models' folder: DDColor tiny (ImageNet), fp16 weights, float32 I/O (docs/spec/image-editor.md, Colorize) */
export const COLORIZE_MODEL_FILE = 'ddcolor-tiny_fp16.onnx'

/** the image editor's Smart Denoise model in the models' folder: NAFNet-SIDD-width32, fp16 (docs/spec/image-editor.md) */
export const DENOISE_MODEL_FILE = 'nafnet-sidd-w32_fp16.onnx'

/** the desktop app's larger models (docs/spec/desktop.md, Larger AI models): Real-ESRGAN x4plus and BiRefNet lite */
export const LARGER_UPSCALE_FILE = 'larger/realesrgan-x4plus_fp16.onnx'
export const LARGER_CUTOUT_FILE = 'larger/birefnet-lite_fp16.onnx'

/** how long the models worker, and so its opened models, stays after its last request */
export const MODELS_KEPT_MS = 120_000

/** whether the build ships the AI fill model ('off' without the inpaint pack; on elsewhere, tests included) */
export const aiFillShipped = (): boolean => import.meta.env.GLADOFFICE_AI_FILL !== 'off'

/** whether the build ships the Colorize model ('off' without the colorize pack; on elsewhere, tests included) */
export const colorizeShipped = (): boolean => import.meta.env.GLADOFFICE_COLORIZE !== 'off'

/** whether the build ships the Smart Denoise model ('off' without the denoise pack; on elsewhere, tests included) */
export const denoiseShipped = (): boolean => import.meta.env.GLADOFFICE_DENOISE !== 'off'

export const modelFolder = (): string =>
  new URL(import.meta.env.GLADOFFICE_CUTOUT || 'cutout/dev/', document.baseURI).href

/**
 * The models downloaded on their own, on the web and in the desktop and mobile apps, which do
 * not carry them (owner decision D4, 2026-12-10; docs/spec/desktop.md, What the app carries):
 * each at a URL of its content (`models/<sha>/`), listed with each piece's size and SHA-256 in
 * the build's own models' folder (`downloads.json`)
 */
export const APP_DOWNLOADS: readonly string[] = [COLORIZE_MODEL_FILE, DENOISE_MODEL_FILE]

/** where those models are: our own site in the apps (`GLADOFFICE_MODELS_URL`), else this origin */
export const modelsSite = (): string =>
  new URL(import.meta.env.GLADOFFICE_MODELS_URL || './', document.baseURI).href

export const ortFolder = (): string =>
  new URL(import.meta.env.GLADOFFICE_ORT || 'ort/dev/', document.baseURI).href
