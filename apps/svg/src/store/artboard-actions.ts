// SPDX-License-Identifier: Apache-2.0
import { drawnBox } from '../io/drawn-bounds'
import { stillAt, wholePixels } from '../io/export-part'
import { isArtboard } from '../model/artboards'
import { createRect } from '../model/factories'
import { getNodeWorldMatrix, parentIndex, topLevelIds } from '../model/geometry'
import { ARTBOARD_ATTR } from '../model/types'
import { AgentBatchCommand } from './agent-commands'
import type { Editor } from './editor.svelte'

const IDENTITY = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

/**
 * An artboard round each selected layer, of its size and with its name, above every layer
 * (docs/spec/svg-editor.md, Artboards): one undo step, the artboards selected.
 */
export function makeArtboards(editor: Editor): void {
  const { project } = editor.document
  const still = stillAt(project, editor.playback.currentTime, editor.mode.mode === 'design')
  const parents = parentIndex(still)
  const boards = topLevelIds(project, editor.selection.selectedIds).flatMap((id) => {
    const node = still.nodes[id]!
    const parent = parents.get(id)
    const box = drawnBox(still, id, parent ? getNodeWorldMatrix(still, parent) : IDENTITY)
    if (!box || isArtboard(node)) return []
    const { x, y, width, height } = wholePixels(box)
    return createRect({
      id: crypto.randomUUID(),
      name: node.name,
      width,
      height,
      transform: { x, y },
      fill: { kind: 'none' },
      attrs: { [ARTBOARD_ATTR]: '' },
    })
  })
  if (!boards.length) return
  const ids = boards.map(({ id }) => id)
  const after = {
    ...project,
    nodes: { ...project.nodes, ...Object.fromEntries(boards.map((board) => [board.id, board])) },
    rootIds: [...project.rootIds, ...ids],
  }
  editor.document.execute(AgentBatchCommand(project, after, 'Make artboards'))
  editor.selection.select(ids)
}
