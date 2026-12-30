// SPDX-License-Identifier: Apache-2.0
/**
 * One picture file through a batch recipe in the page (docs/spec/conversions.md, 10.9): opened
 * and saved by the editor's own codecs, so its layers and metadata stay where the format has them.
 */
import { stripPictureMetadata } from '@gladoffice/ooxml-repair/picture'
import { stepOption, type RecipeStep } from '@gladoffice/platform/recipes'
import { isAnimation } from '../animation/frames'
import { decode, QUALITY_START, saveBytes, typeFor } from '../codec'
import { docFrom } from '../doc'
import { losslessWebp } from '../formats/losses'
import { install } from '../layers/model'
import { commitText } from '../text/commit'
import type { BatchFile } from './batch'
import { applyPictureSteps } from './recipe'

/** `file` after the recipe's picture steps, written as `ext` */
export async function runPictureSteps(
  file: File,
  steps: readonly RecipeStep[],
  ext: string,
  /** what an animated picture is refused with: a step would keep one frame of it */
  animated: string,
): Promise<Omit<BatchFile, 'name'>> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = typeFor(`.${ext}`)
  const clean = steps.some(({ step }) => step === 'image-clean')
  const opened = await decode(file, { bytes })
  if (isAnimation(opened.layers ?? [])) throw new Error(animated)
  const edits = steps.some(({ step }) => step !== 'image-clean' && step !== 'export')
  if (clean && !edits && opened.type === type) {
    const cut = stripPictureMetadata(bytes)
    if (cut !== bytes) return { bytes: cut, mimeType: type }
  }
  const doc = docFrom(opened, 'Background')
  if (doc.advanced) install(doc)
  await applyPictureSteps(doc, steps, {
    text: (target, spec) => commitText({ doc: target }, spec),
    logo: async (url) => (await decode(url)).pixels,
  })
  if (clean) delete doc.info
  const asked = stepOption(steps, 'image-compress', 'quality') as number | undefined
  const quality = asked ?? QUALITY_START[type]
  const options =
    type === 'image/webp' && asked === undefined && losslessWebp(bytes)
      ? { lossless: true }
      : quality === undefined
        ? undefined
        : { quality }
  return {
    bytes: await saveBytes(doc, type, options, clean ? undefined : bytes),
    mimeType: type,
  }
}
