// SPDX-License-Identifier: Apache-2.0
// The equation dialogs' error line in the UI language, following a live language switch
// (docs/spec/equations.md, Error messages).
import { latexErrorLoaders, latexErrorMessage, latexErrorsEn } from '../latex-errors/index'
import { reactiveStrings } from './reactive-strings.svelte'

const strings = reactiveStrings(latexErrorsEn, latexErrorLoaders)

/** what is wrong with `latex` and where, for an error `latexToOmml` threw on it */
export function latexErrorText(error: unknown, latex: string, lang: string): string {
  const { key, params } = latexErrorMessage(error, latex)
  return strings.text(lang, key, params)
}
