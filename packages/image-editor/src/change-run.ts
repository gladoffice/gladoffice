// SPDX-License-Identifier: Apache-2.0
// A run of option changes to one shape or text layer as one undo step (docs/spec/image-editor.md,
// Document, Undo and Redo).
import type { PictureDoc } from './doc'
import type { Step } from './history'
import type { Layer } from './pixels'

const runs = new WeakMap<Step, { layer: Layer; time: number }>()

/**
 * Takes back the last step when it is a change named `label` of this same `layer` that ended less
 * than a second ago: the next change is then made from before the run, so the history holds one
 * copy of the layer, not one per change.
 */
export function resumeRun(doc: PictureDoc, layer: Layer, label: Step['label']): void {
  const { last } = doc.history
  const run = last && runs.get(last)
  if (run?.layer === layer && last!.label === label && performance.now() - run.time < 1000)
    doc.history.cancelLast(last)
}

/** `step`, just made on `layer`, may be taken into the next change */
export function markRun(step: Step | null, layer: Layer): void {
  if (step) runs.set(step, { layer, time: performance.now() })
}
