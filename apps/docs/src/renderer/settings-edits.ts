// SPDX-License-Identifier: Apache-2.0
/**
 * Every change of a saved setting outside the body text (page colour, sections, header
 * and footer, styles, watermark…) is a change of the document: the save counter's
 * (docs/spec/agent-rpc.md, One save contract), and an edit the shell copies (quality.md, Data
 * safety). A change back to the saved value counts too; the body text reports its own edits.
 */
export function createSettingsEditReporter(report: () => void) {
  let last: { owner: unknown; values: readonly unknown[] } | undefined
  /** `values`: the settings of a save snapshot; `owner`: the document they belong to */
  return (owner: unknown, values: readonly unknown[]): void => {
    const previous = last
    last = { owner, values }
    // another document opened: no edit
    if (!previous || previous.owner !== owner) return
    if (
      previous.values.length === values.length &&
      values.every((value, index) => Object.is(value, previous.values[index]))
    )
      return
    report()
  }
}
