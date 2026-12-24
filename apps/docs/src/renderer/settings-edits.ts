// SPDX-License-Identifier: Apache-2.0
import { DOCUMENT_SETTINGS } from './document-save-snapshot'

/**
 * Every change of a saved setting outside the body text (page colour, sections, header
 * and footer, styles, watermark…) is an edit the shell copies: it skips a tab with no
 * reported edit since its last recovery copy (docs/spec/quality.md, Data safety). The
 * body text reports its own edits.
 */
export function createSettingsEditReporter(report: (names: string) => void) {
  let last: { owner: unknown; values: readonly unknown[]; dirty: boolean } | undefined
  /** `values`: the settings of a save snapshot; `dirty`: the document has unsaved changes. */
  return (owner: unknown, values: readonly unknown[], dirty: boolean): void => {
    const previous = last
    last = { owner, values, dirty }
    // another document opened, or what opening one fills in: no edit; one back to the saved
    // values is one
    if (!previous || previous.owner !== owner || !(dirty || previous.dirty)) return
    const names = DOCUMENT_SETTINGS.filter((_, at) => !Object.is(values[at], previous.values[at]))
    if (names.length) report(names.join(', '))
  }
}
