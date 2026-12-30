// SPDX-License-Identifier: Apache-2.0
/**
 * One picture file through a batch recipe in the page (docs/spec/conversions.md, 10.9): opened
 * and saved by the editor's own codecs, so its layers and metadata stay where the format has them.
 */
import { stepOption, type RecipeStep } from '@gladoffice/platform/recipes'
import { isAnimation } from '../animation/frames'
import { decode, QUALITY_START, saveBytes, typeFor } from '../codec'
import { docFrom } from '../doc'
import { lossText } from '../formats/loss-text'
import { losslessWebp } from '../formats/losses'
import { install } from '../layers/model'
import { commitText } from '../text/commit'
import { pictureReasons, type BatchFile } from './batch'
import { applyPictureSteps, keptBytes } from './recipe'

/** `file` after the recipe's picture steps, written as `ext` */
export async function runPictureSteps(
  file: File,
  steps: readonly RecipeStep[],
  ext: string,
  /** the page's language, and what an animated picture is refused with: a step would keep one frame */
  { lang, animated }: { lang: string; animated: string },
): Promise<Omit<BatchFile, 'name'> & { notes?: string[] }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = typeFor(`.${ext}`)
  const clean = steps.some(({ step }) => step === 'image-clean')
  const opened = await decode(file, { bytes }).catch(async (error: unknown) => {
    throw new Error((await pictureReasons(lang))(error))
  })
  const { loses = [], undrawn = [] } = opened
  // an animated AVIF opens as its first picture
  if (isAnimation(opened.layers ?? []) || loses.includes('frames')) throw new Error(animated)
  const doc = docFrom(opened, 'Background')
  if (doc.advanced) install(doc)
  const changed = await applyPictureSteps(doc, steps, {
    text: (target, spec) => commitText({ doc: target }, spec),
    logo: async (url) => (await decode(url)).pixels,
  })
  const asked = stepOption(steps, 'image-compress', 'quality') as number | undefined
  const kept = !changed && opened.type === type ? keptBytes(bytes, ext, clean) : undefined
  if (kept && asked === undefined) return { bytes: kept, mimeType: type }
  if (clean) delete doc.info
  const quality = asked ?? QUALITY_START[type]
  const options =
    type === 'image/webp' && asked === undefined && losslessWebp(bytes)
      ? { lossless: true }
      : quality === undefined
        ? undefined
        : { quality }
  const made = await saveBytes(doc, type, options, clean ? undefined : bytes)
  // compressing never makes a file larger
  if (kept && kept.length <= made.length) return { bytes: kept, mimeType: type }
  const left = loses.filter((loss) => !(clean && loss === 'metadata'))
  const note = await lossText(
    left,
    type === 'image/vnd.adobe.photoshop' ? [] : undrawn,
    lang,
    false,
  )
  return { bytes: made, mimeType: type, notes: note ? [note] : [] }
}
