// SPDX-License-Identifier: Apache-2.0
import type { Project } from '../model/types'
import type { Command } from './commands'

/**
 * A batch of AI ops as one undo step (docs/spec/svg-editor.md, AI). The catalog already
 * applied the batch to `before`, purely; the command writes that result. It carries no
 * `nodePropsChange` or `bonePoseChange`, so the auto-key path never turns it into keys at
 * the playhead: the batch says itself which keys it writes. When the document is no
 * longer `before`, it changes nothing.
 */
export function AgentBatchCommand(before: Project, after: Project): Command {
  return {
    label: 'AI edit',
    apply(project) {
      return project === before ? after : project
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}
