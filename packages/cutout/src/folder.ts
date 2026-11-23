// SPDX-License-Identifier: Apache-2.0
/**
 * The page's URLs of the AI models' folders (docs/spec/architecture.md, Heavy files on use),
 * absolute and ending in `/`: the models' versioned folder (`cutout/<hash>/`: Remove
 * Background's U²-Net and the picture editor's AI fill model) and the one onnxruntime-web
 * runtime's folder (`ort/<hash>/`, `@gladoffice/heavy-files/ort`).
 */

/** the picture editor's AI fill model in the models' folder: MI-GAN 512 (Places2), fp16 (docs/spec/image-editor.md) */
export const INPAINT_MODEL_FILE = 'migan_pipeline_fp16.onnx'

/** whether the build ships the AI fill model ('off' without the inpaint pack; on elsewhere, tests included) */
export const aiFillShipped = (): boolean => import.meta.env.GLADOFFICE_AI_FILL !== 'off'

export const modelFolder = (): string =>
  new URL(import.meta.env.GLADOFFICE_CUTOUT || 'cutout/dev/', document.baseURI).href

export const ortFolder = (): string =>
  new URL(import.meta.env.GLADOFFICE_ORT || 'ort/dev/', document.baseURI).href
