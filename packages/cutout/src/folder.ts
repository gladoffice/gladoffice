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

/** whether the build ships the AI fill model ('off' without the inpaint pack; on elsewhere, tests included) */
export const aiFillShipped = (): boolean => import.meta.env.GLADOFFICE_AI_FILL !== 'off'

/** whether the build ships the Colorize model ('off' without the colorize pack; on elsewhere, tests included) */
export const colorizeShipped = (): boolean => import.meta.env.GLADOFFICE_COLORIZE !== 'off'

/** whether the build ships the Smart Denoise model ('off' without the denoise pack; on elsewhere, tests included) */
export const denoiseShipped = (): boolean => import.meta.env.GLADOFFICE_DENOISE !== 'off'

export const modelFolder = (): string =>
  new URL(import.meta.env.GLADOFFICE_CUTOUT || 'cutout/dev/', document.baseURI).href

/**
 * The models the desktop and mobile apps do not carry (owner decision D4, 2026-12-10;
 * docs/spec/desktop.md, What the app carries): an app build (`GLADOFFICE_MODELS_URL`, our own
 * site) leaves them out of its folder, and the page downloads them from the site's folder of
 * the same name, as the web app does.
 */
export const APP_DOWNLOADS: readonly string[] = [COLORIZE_MODEL_FILE, DENOISE_MODEL_FILE]

/** whether this is an app build that does not carry `file` */
export const downloadedInApp = (file: string): boolean =>
  !!import.meta.env.GLADOFFICE_MODELS_URL && APP_DOWNLOADS.includes(file)

/** the folder `file` loads from: our site's for a model the app does not carry */
export const modelFolderOf = (file: string): string =>
  downloadedInApp(file)
    ? new URL(
        import.meta.env.GLADOFFICE_CUTOUT || 'cutout/dev/',
        import.meta.env.GLADOFFICE_MODELS_URL,
      ).href
    : modelFolder()

export const ortFolder = (): string =>
  new URL(import.meta.env.GLADOFFICE_ORT || 'ort/dev/', document.baseURI).href
