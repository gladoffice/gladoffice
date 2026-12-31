// SPDX-License-Identifier: Apache-2.0
/**
 * A recipe's steps on one file in the page (docs/spec/conversions.md, 10.9): the PDF editor's,
 * the image editor's and the Office cores, loaded on the first file that needs them. An export to
 * another kind of file is the runner's, with what the steps made.
 */
import { isProtectedPackage } from '@gladoffice/platform/protected-package'
import { recipeKind, recipeTarget, type RecipeStep } from '@gladoffice/platform/recipes'
import { openErrorText } from '@gladoffice/ui/open-errors'
import { currentLang } from '../i18n/runtime.svelte'
import { recipeWord, recipeWordsLoaded } from './recipe-strings'

/** what the recipe makes of a file by its name, or why it does not take it */
export function recipeFit(
  steps: readonly RecipeStep[],
  name: string,
): { ext: string; convertTo?: string } | { reason: string } {
  const target = recipeTarget(steps, name)
  if (!('problem' in target)) return target
  if (target.problem === 'no-quality') {
    const format = name.split('.').pop()!.toUpperCase()
    return { reason: recipeWord('noQuality', { format }) }
  }
  // a recipe for any file refuses none
  const kind = recipeKind(steps) as Exclude<ReturnType<typeof recipeKind>, 'any'>
  return { reason: recipeWord(`only ${kind}`) }
}

async function runOffice(
  file: File,
  steps: readonly RecipeStep[],
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; notes: string[] }> {
  let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer())
  if (isProtectedPackage({ name: file.name, bytes })) {
    // nobody sees a password prompt here
    const { openUnasked } = await import('@gladoffice/docs-core/docx-crypto')
    const opened = await openUnasked({ name: file.name, bytes })
    if (!opened) throw new Error(await openErrorText(currentLang(), 'needsPassword'))
    bytes = opened.bytes
  }
  const [{ runOfficeSteps }, { officeKind }] = await Promise.all([
    import('@gladoffice/docs-core/office-recipe'),
    import('@gladoffice/ooxml-repair'),
  ])
  const done = await runOfficeSteps(bytes, officeKind(file.name)!, steps, {
    signal,
    picture: async (picture, name, changes, ext) => {
      const { runPictureSteps } = await import('@gladoffice/image-editor/batch/recipe-file')
      const words = { lang: currentLang(), animated: recipeWord('animated') }
      const made = runPictureSteps(new File([picture as BlobPart], name), changes, ext, words)
      return (await made.catch(() => undefined))?.bytes
    },
  })
  return {
    bytes: done.bytes,
    notes: done.notes.map(({ code, ...params }) => recipeWord(`office ${code}`, params)),
  }
}

/** `file` after the steps that change it, written as `ext` */
export async function runSteps(
  file: File,
  steps: readonly RecipeStep[],
  ext: string,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; mimeType: string; notes?: string[] }> {
  await recipeWordsLoaded()
  if (recipeKind(steps) === 'pdf') {
    const { recipePdf } = await import('@gladoffice/pdf/recipe-pdf')
    const done = await recipePdf(new Uint8Array(await file.arrayBuffer()), steps, signal)
    return { ...done, mimeType: 'application/pdf' }
  }
  if (recipeKind(steps) !== 'image')
    return { ...(await runOffice(file, steps, signal)), mimeType: file.type }
  const { runPictureSteps } = await import('@gladoffice/image-editor/batch/recipe-file')
  return runPictureSteps(file, steps, ext, {
    lang: currentLang(),
    animated: recipeWord('animated'),
  })
}
