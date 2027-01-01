// SPDX-License-Identifier: Apache-2.0
// The build's heavy files on use (docs/spec/architecture.md, Heavy files on use;
// @gladoffice/heavy-files): Remove Background's, the AI fill's and Smart Upscale & Enhance's models (cutout/<hash>/), the one onnxruntime-web
// runtime (ort/<hash>/) and speech's model, voices and G2P data (tts/<hash>/, gzipped; absent
// when packages/tts/files/ is empty, and then speech reports "not available"). Speech to text's
// and the offline translation's models are downloaded on their own (modelDownloads).
import { existsSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import {
  heavyDevFiles,
  heavyFolder,
  modelFiles,
  ortFolder,
} from '../../../packages/heavy-files/files'
import { DOWNLOADS_FILE } from '../../../packages/heavy-files/src/download'
import {
  COLORIZE_MODEL_FILE,
  DENOISE_MODEL_FILE,
  INPAINT_MODEL_FILE,
  MODEL_FILE,
  UPSCALE_MODEL_FILE,
} from '../../../packages/cutout/src/folder'
import { repoRoot } from './build-env'

/**
 * the image editor's AI fill model (docs/spec/image-editor.md, Content-aware fill, AI mode),
 * from the `inpaint` pack (tools/packs): a build refuses without it (packed-files.ts), a dev
 * server or test run warns and the AI option stays hidden
 */
const inpaintModel = resolve(repoRoot, 'packages/cutout/inpaint', INPAINT_MODEL_FILE)
export const aiFillShipped = existsSync(inpaintModel)
if (!aiFillShipped)
  console.warn(
    `${INPAINT_MODEL_FILE} is missing (the inpaint pack: bun run assets:fetch); building without the image editor's AI fill.`,
  )

/**
 * the image editor's Colorize model (docs/spec/image-editor.md, Colorize), from the `colorize`
 * pack (optional until published): a build without it warns and the row stays hidden. Colorize
 * ships in Beta (owner decision, 2026-12-10): only a build with GLADOFFICE_COLORIZE=on uses the pack
 */
const colorizeModel = resolve(repoRoot, 'packages/cutout/colorize', COLORIZE_MODEL_FILE)
export const colorizeShipped = process.env.GLADOFFICE_COLORIZE === 'on' && existsSync(colorizeModel)
if (process.env.GLADOFFICE_COLORIZE === 'on' && !colorizeShipped)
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

/** the offline translation (docs/spec/translate-offline.md), the `translate` pack */
export const translateShipped = existsSync(
  resolve(repoRoot, 'packages/translate/files/engine.wasm.gz'),
)
if (!translateShipped)
  console.warn(
    "The translate pack is missing (bun run assets:fetch); building without Translate document's This device.",
  )

/** every file under packages/<name>/<folder>/ but notes and licences (they go to the notices) */
function packageFiles(name: string, folder = 'files'): Record<string, string> {
  const root = resolve(repoRoot, 'packages', name, folder)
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

/**
 * The files of speech to text and of the offline translation as they are served (docs/spec/stt.md,
 * 3; translate-offline.md): gzipped in the pack, named without `.gz`, which a host would announce
 * as an encoding and the browser unpack
 */
const gzippedModels = (name: 'stt' | 'translate') =>
  Object.fromEntries(
    Object.entries(packageFiles(name)).map(([file, path]) => [
      `${name}/${file.replace(/\.gz$/, '')}`,
      path,
    ]),
  )

/**
 * The desktop app's larger models (docs/spec/desktop.md, Larger AI models), the `larger` pack:
 * every build lists those it has, and the app offers only what its build lists
 */
const largerModels = () =>
  Object.fromEntries(
    Object.entries(packageFiles('cutout', 'larger')).map(([name, path]) => [
      `larger/${name}`,
      path,
    ]),
  )

/**
 * Colorize's, Smart Denoise's (APP_DOWNLOADS), speech to text's and the offline translation's
 * models, each at `models/<its SHA-256>/`, which
 * every deploy serves while the model is unchanged and the desktop and mobile apps, which do not
 * carry them, download from our site (docs/spec/desktop.md, What the app carries); their pieces'
 * sizes and SHA-256 are in the models' folder (`downloads.json`)
 */
export const modelDownloads = modelFiles(() => ({
  ...(colorizeShipped ? { [COLORIZE_MODEL_FILE]: colorizeModel } : {}),
  ...(denoiseShipped ? { [DENOISE_MODEL_FILE]: denoiseModel } : {}),
  ...gzippedModels('stt'),
  ...gzippedModels('translate'),
  ...largerModels(),
}))

export const cutoutFiles = heavyFolder(
  'cutout',
  () => ({
    [MODEL_FILE]: resolve(repoRoot, 'packages/cutout/assets', MODEL_FILE),
    // Smart Upscale & Enhance's model (docs/spec/image-editor.md), in git beside U²-Net
    [UPSCALE_MODEL_FILE]: resolve(repoRoot, 'packages/cutout/assets', UPSCALE_MODEL_FILE),
    ...(aiFillShipped ? { [INPAINT_MODEL_FILE]: inpaintModel } : {}),
  }),
  { extra: () => ({ [DOWNLOADS_FILE]: modelDownloads.json() }) },
)

export const ortFiles = ortFolder

export const speechFiles = heavyFolder('tts', () => packageFiles('tts'), { gzip: true })

/** the dev server answers each folder's files from their sources */
export const heavyFilesDev = () =>
  heavyDevFiles([cutoutFiles, ortFiles, speechFiles, modelDownloads.dev])
