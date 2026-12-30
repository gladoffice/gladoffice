// SPDX-License-Identifier: Apache-2.0
/**
 * A recipe's steps on one file in the page (docs/spec/conversions.md, 10.9): the PDF editor's
 * and the image editor's cores, loaded on the first file that needs them. An export to another
 * kind of file is the runner's, with what the steps made.
 */
import { recipeKind, recipeTarget, type RecipeStep } from '@gladoffice/platform/recipes'
import { currentLang } from '../i18n/runtime.svelte'
import { recipeWord } from './recipe-strings'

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
  return { reason: recipeWord(recipeKind(steps) === 'pdf' ? 'onlyPdf' : 'onlyPictures') }
}

/** `file` after the steps that change it, written as `ext` */
export async function runSteps(
  file: File,
  steps: readonly RecipeStep[],
  ext: string,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; mimeType: string; notes?: string[] }> {
  if (recipeKind(steps) === 'pdf') {
    const { recipePdf } = await import('@gladoffice/pdf/recipe-pdf')
    const done = await recipePdf(new Uint8Array(await file.arrayBuffer()), steps, signal)
    return { ...done, mimeType: 'application/pdf' }
  }
  const { runPictureSteps } = await import('@gladoffice/image-editor/batch/recipe-file')
  return runPictureSteps(file, steps, ext, {
    lang: currentLang(),
    animated: recipeWord('animated'),
  })
}
