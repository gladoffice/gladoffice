// SPDX-License-Identifier: Apache-2.0
/**
 * The editor's path operations (docs/spec/svg-effects.md, Path operations): Edit › Reverse
 * path direction and Simplify path on the selected paths, and the Node tool's Break at point
 * and Join end points on the selected anchors. Each is one undo step.
 */
import { isEndAnchor } from '../engine/path-ops'
import { parseEditablePath } from '../engine/path-edit'
import { msg } from '../i18n'
import type { Project } from '../model/types'
import type { Editor } from './editor.svelte'
import { breakPathAt, joinPathEnds, reversePaths, simplifyPaths } from './path-ops'
import type { Clipper } from '../engine/region'
import type { OffsetCorners } from '../engine/path-ops'
import type { OffsetRefusalReason } from '../agent/path-ops'

function run(editor: Editor, label: string, edit: (project: Project) => Project): void {
  const next = edit(editor.document.project)
  if (next === editor.document.project) return
  editor.document.execute({ label, apply: () => next, invert: (project) => project })
}

const selectedPaths = (editor: Editor) =>
  editor.selection.selectedIds.filter((id) => editor.document.project.nodes[id]?.type === 'path')

export const canEditSelectedPaths = (editor: Editor) => selectedPaths(editor).length > 0

export function reverseSelectedPaths(editor: Editor): void {
  run(editor, 'Reverse path direction', (project) => reversePaths(project, selectedPaths(editor)))
}

export function simplifySelectedPaths(editor: Editor): void {
  run(editor, 'Simplify path', (project) => simplifyPaths(project, selectedPaths(editor)))
}

/**
 * Offset path on the selected paths as one undo step; the clipper loads on first use. A path
 * with `pathD` keys, unreadable data or nothing left after the offset refuses the whole
 * step: the result names the layer and the reason (null when it was applied, or the code did
 * not load, which a toast says).
 */
export async function offsetSelectedPaths(
  editor: Editor,
  distance: number,
  corners: OffsetCorners,
): Promise<{ name: string; reason: OffsetRefusalReason } | null> {
  if (!canEditSelectedPaths(editor) || distance === 0) return null
  let engine: typeof import('../agent/path-ops')
  let clip: Clipper
  try {
    // the offset code is the agent's, which stays out of the editor's first chunk, as the regions do
    ;[engine, clip] = await Promise.all([
      import('../agent/path-ops'),
      import('../engine/region').then(({ loadClipper }) => loadClipper()),
    ])
  } catch {
    editor.showToast(msg('boolean.loadFailed'), 'error')
    return null
  }
  // read after the load: the selection may have changed meanwhile
  const ids = selectedPaths(editor)
  try {
    const next = engine.offsetPaths(editor.document.project, ids, distance, clip, corners)
    run(editor, 'Offset path', () => next)
    return null
  } catch (error) {
    if (!(error instanceof engine.OffsetRefusal)) throw error
    const name = editor.document.project.nodes[error.nodeId]?.name ?? error.nodeId
    return { name, reason: error.cause }
  }
}

/** The one selected anchor, when it can break its subpath (a closed one, or an inner anchor). */
export function breakableAnchor(editor: Editor) {
  const [anchor, ...rest] = editor.nodeEdit.selected
  if (!anchor || rest.length) return null
  const node = editor.document.project.nodes[anchor.nodeId]
  const subpath = node?.type === 'path' ? parseEditablePath(node.d)?.subpaths[anchor.subpath] : null
  if (!subpath) return null
  const inner = anchor.index > 0 && anchor.index < subpath.anchors.length - 1
  return subpath.closed || inner ? anchor : null
}

/** The two selected anchors, when they are different end anchors of one path. */
export function joinableAnchors(editor: Editor) {
  const [from, to, ...rest] = editor.nodeEdit.selected
  if (!from || !to || rest.length || from.nodeId !== to.nodeId) return null
  if (from.subpath === to.subpath && from.index === to.index) return null
  const node = editor.document.project.nodes[from.nodeId]
  const path = node?.type === 'path' ? parseEditablePath(node.d) : null
  return path && isEndAnchor(path, from) && isEndAnchor(path, to) ? { from, to } : null
}

export function breakAtSelectedAnchor(editor: Editor): void {
  const anchor = breakableAnchor(editor)
  if (!anchor) return
  run(editor, 'Break path', (project) => breakPathAt(project, anchor.nodeId, anchor))
  editor.nodeEdit.select([])
}

export function joinSelectedEnds(editor: Editor): void {
  const pair = joinableAnchors(editor)
  if (!pair) return
  run(editor, 'Join end points', (project) =>
    joinPathEnds(project, pair.from.nodeId, pair.from, pair.to),
  )
  editor.nodeEdit.select([])
}
