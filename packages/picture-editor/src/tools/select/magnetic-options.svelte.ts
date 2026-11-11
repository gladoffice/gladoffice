// SPDX-License-Identifier: Apache-2.0
// The magnetic lasso's options (docs/spec/picture-editor.md, Selection tools), reactive for its bar.
export class MagneticOptions {
  /** px round the pointer searched for an edge, 1–40 */
  width = $state(10)
  /** %: weaker edges do not attract, 1–100 */
  contrast = $state(10)
  /** how often anchors drop by themselves, 0–100 (0: never) */
  frequency = $state(57)
}
