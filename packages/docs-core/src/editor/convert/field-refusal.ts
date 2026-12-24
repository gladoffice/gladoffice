// SPDX-License-Identifier: Apache-2.0
// The refusal of a save that would lose a field, or write one twice (docs/spec/docs-source-roundtrip.md, Every
// field written once): nothing is written, the edits stay in the open tab, and the user may
// save a copy in another format or undo the change.

/** the code of a save refused because it would lose a field */
export const PARAGRAPH_MARKUP_KEPT = 'paragraph-markup-kept'

/** The refusal; `check`: what differed (for a bug report and the corpus round trip). */
export function fieldRefusal(check: string, fault = 'lose a field'): Error {
  return Object.assign(new Error(`a save would ${fault}: ${check}`), {
    code: PARAGRAPH_MARKUP_KEPT,
    check,
  })
}
