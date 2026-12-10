// SPDX-License-Identifier: Apache-2.0
// The build's heavy files on use (docs/spec/architecture.md, Heavy files on use;
// @gladoffice/heavy-files): Remove Background's, the AI fill's and Smart Upscale & Enhance's models (cutout/<hash>/), the one onnxruntime-web
// runtime (ort/<hash>/) and speech's model, voices and G2P data (tts/<hash>/, gzipped; absent
// when packages/tts/files/ is empty, and then speech reports "not available").
import { existsSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { heavyDevFiles, heavyFolder, ortFolder } from '../../../packages/heavy-files/files'
import {
  APP_DOWNLOADS,
  COLORIZE_MODEL_FILE,
  DENOISE_MODEL_FILE,
  INPAINT_MODEL_FILE,
  MODEL_FILE,
  UPSCALE_MODEL_FILE,
} from '../../../packages/cutout/src/folder'
import { repoRoot } from './build-env'

/**
 * the image editor's AI fill model (docs/spec/image-editor.md, Content-aware fill, AI mode),
 * from the `inpaint` pack (tools/packs, optional until published): a build without it warns
 * and the AI option stays hidden
 */
const inpaintModel = resolve(repoRoot, 'packages/cutout/inpaint', INPAINT_MODEL_FILE)
export const aiFillShipped = existsSync(inpaintModel)
if (!aiFillShipped)
  console.warn(
    `${INPAINT_MODEL_FILE} is missing (the inpaint pack: bun run assets:fetch); building without the image editor's AI fill.`,
  )

/**
 * the image editor's Colorize model (docs/spec/image-editor.md, Colorize), from the `colorize`
 * pack (optional until published): a build without it warns and the row stays hidden
 */
const colorizeModel = resolve(repoRoot, 'packages/cutout/colorize', COLORIZE_MODEL_FILE)
export const colorizeShipped = existsSync(colorizeModel)
if (!colorizeShipped)
  console.warn(
    `${COLORIZE_MODEL_FILE} is missing (the colorize pack: bun run assets:fetch); building without the image editor's Colorize.`,
  )

/** Smart Denoise's model (docs/spec/image-editor.md, Smart Denoise), the `denoise` pack, as the AI fill's */
const denoiseModel = resolve(repoRoot, 'packages/cutout/denoise', DENOISE_MODEL_FILE)
export const denoiseShipped = existsSync(denoiseModel)
if (!denoiseShipped)
  console.warn(
    `${DENOISE_MODEL_FILE} is missing (the denoise pack: bun run assets:fetch); building without the image editor's Smart Denoise.`,
  )

export const cutoutFiles = heavyFolder('cutout', () => ({
  [MODEL_FILE]: resolve(repoRoot, 'packages/cutout/assets', MODEL_FILE),
  // Smart Upscale & Enhance's model (docs/spec/image-editor.md), in git beside U²-Net
  [UPSCALE_MODEL_FILE]: resolve(repoRoot, 'packages/cutout/assets', UPSCALE_MODEL_FILE),
  ...(aiFillShipped ? { [INPAINT_MODEL_FILE]: inpaintModel } : {}),
  ...(colorizeShipped ? { [COLORIZE_MODEL_FILE]: colorizeModel } : {}),
  ...(denoiseShipped ? { [DENOISE_MODEL_FILE]: denoiseModel } : {}),
}))

/**
 * what the desktop and mobile apps' build (GLADOFFICE_MODELS_URL, apps/desktop/scripts/
 * app-web.mjs) leaves out of `cutout/<hash>/`: Colorize's and Smart Denoise's models, which the
 * app downloads from our site's folder of the same name (docs/spec/desktop.md, What the app
 * carries). The folder keeps its name and list, so it is the site's.
 */
export const appLeavesOut: readonly string[] = process.env.GLADOFFICE_MODELS_URL
  ? APP_DOWNLOADS
  : []

export const ortFiles = ortFolder

/** every file under packages/tts/files/ but notes and licences (they go to the notices) */
function speechSources(): Record<string, string> {
  const root = resolve(repoRoot, 'packages/tts/files')
  const out: Record<string, string> = {}
  const walk = (dir: string) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.name.startsWith('.')) continue
      if (entry.isDirectory()) walk(path)
      else if (!/\.md$|LICEN[CS]E|NOTICE|COPYING|README/i.test(entry.name))
        out[relative(root, path).replaceAll('\\', '/')] = path
    }
  }
  walk(root)
  return out
}

export const speechFiles = heavyFolder('tts', speechSources, { gzip: true })

/** the dev server answers each folder's files from their sources */
export const heavyFilesDev = () => heavyDevFiles([cutoutFiles, ortFiles, speechFiles])
