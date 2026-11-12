// SPDX-License-Identifier: Apache-2.0
// The Pen's work path and what its options bar follows (docs/spec/picture-editor.md, Full
// picture editor › More selection tools). One work path at a time; never saved with the file.
import type { PenPath } from './path'

export class PenState {
  /** the work path (changed in place while drawing; `count` tells the bar) */
  path: PenPath | null = null
  /** the work path's number of points, for the options bar */
  count = $state(0)
}
