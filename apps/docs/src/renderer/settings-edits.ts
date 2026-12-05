// SPDX-License-Identifier: Apache-2.0
/**
 * Every change of a saved setting outside the body text (page colour, sections, header
 * and footer, styles, watermark…) is an edit the shell copies: it skips a tab with no
 * reported edit since its last recovery copy (docs/spec/quality.md, Data safety). The
 * body text reports its own edits.
 */
export function createSettingsEditReporter(report: () => void) {
  let last: { owner: unknown; values: readonly unknown[] } | undefined
  /** `values`: the settings of a save snapshot; `dirty`: the document has unsaved changes. */
  return (owner: unknown, values: readonly unknown[], dirty: boolean): void => {
    const previous = last
    last = { owner, values }
    // another document opened, or nothing to save: no edit
    if (!dirty || !previous || previous.owner !== owner) return
    if (
      previous.values.length === values.length &&
      values.every((value, index) => Object.is(value, previous.values[index]))
    )
      return
    report()
  }
}
