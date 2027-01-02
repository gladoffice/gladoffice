// SPDX-License-Identifier: Apache-2.0
// How much the undo history may hold (docs/spec/svg-editor.md, Undo history).
import { heldBeside } from '@gladoffice/platform/history-size'
import type { Project } from '../model/types'

/** measured in V8: a step of a small drawing takes about 650 bytes, each layer beside it 15 more */
const STEP = 300

/** About how many bytes a step keeps alive: what its `before` does not share with `after`. */
export function heldBytes(before: Project, after: Project): number {
  // a drawing read anew holds its own copy of every text, equal ones too
  const anew =
    before.rootIds !== after.rootIds &&
    !Object.entries(before.nodes).some(([id, node]) => after.nodes[id] === node)
  return STEP + heldBeside(before, anew ? undefined : after)
}
