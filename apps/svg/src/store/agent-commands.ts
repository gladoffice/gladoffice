// SPDX-License-Identifier: Apache-2.0
import type { Project } from '../model/types'
import type { Command } from './commands'

/**
 * A change worked out purely from `before` (a batch of AI ops, docs/spec/svg-editor.md, AI;
 * a boolean operation; Trace image) as one undo step: the command writes `after`. It carries
 * no `nodePropsChange` or `bonePoseChange`, so the auto-key path never turns it into keys at
 * the playhead. When the document is no longer `before`, it changes nothing.
 */
export function AgentBatchCommand(before: Project, after: Project, label = 'AI edit'): Command {
  return {
    label,
    apply(project) {
      return project === before ? after : project
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}
