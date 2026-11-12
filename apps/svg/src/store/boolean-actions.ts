// SPDX-License-Identifier: Apache-2.0
// Union, Subtract, Intersect and Exclude from the Edit menu and Properties
// (docs/spec/svg-editor.md, Editing): the AI op's own `agent/boolean.ts`, loaded on first
// use with its clipper, as one undo step.
import type { Clipper } from '../agent/boolean'
import { msg } from '../i18n'
import { isCombinable, type BooleanMode } from '../model/boolean'
import type { NodeId, Project } from '../model/types'
import type { Command } from './commands'
import type { Editor } from './editor.svelte'

export { BOOLEAN_MODES, type BooleanMode } from '../model/boolean'

/** Every node id in paint order, the bottom-most first. */
function paintOrder(project: Project): NodeId[] {
  const order: NodeId[] = []
  const visit = (id: NodeId) => {
    order.push(id)
    const node = project.nodes[id]
    if (node?.type === 'group') node.children.forEach(visit)
  }
  project.rootIds.forEach(visit)
  return order
}

/** The ids that take part in a boolean op, in layer order, the bottom-most first. */
export function booleanShapeIds(project: Project, ids: readonly NodeId[]): NodeId[] {
  const chosen = new Set(
    ids.filter((id) => {
      const node = project.nodes[id]
      return node !== undefined && isCombinable(node)
    }),
  )
  return paintOrder(project).filter((id) => chosen.has(id))
}

/** True when the selection holds two or more shapes a boolean op can combine. */
export function canBooleanSelection(editor: Editor): boolean {
  return booleanShapeIds(editor.document.project, editor.selection.selectedIds).length >= 2
}

/**
 * Combines the selection's shapes into one path in the bottom-most shape's place and
 * style, selects it, and returns its id; an empty result changes nothing and says so.
 */
export async function booleanSelection(editor: Editor, mode: BooleanMode): Promise<NodeId | null> {
  if (!canBooleanSelection(editor)) return null
  let engine: typeof import('../agent/boolean')
  let clip: Clipper
  try {
    engine = await import('../agent/boolean')
    clip = await engine.loadClipper()
  } catch {
    editor.showToast(msg('boolean.loadFailed'), 'error')
    return null
  }
  // read after the load: the selection may have changed meanwhile
  const before = editor.document.project
  const ids = booleanShapeIds(before, editor.selection.selectedIds)
  if (ids.length < 2) return null
  const id = crypto.randomUUID()
  let after: Project
  try {
    after = engine.booleanShapes(before, ids, mode, clip, { id })
  } catch {
    editor.showToast(msg('boolean.empty'), 'warning')
    return null
  }
  const command: Command = {
    label: `Boolean ${mode}`,
    apply: (project) => (project === before ? after : project),
    invert: (preApplyProject) => preApplyProject,
  }
  editor.document.execute(command)
  if (editor.document.project !== after) return null
  editor.selection.select([id])
  return id
}
