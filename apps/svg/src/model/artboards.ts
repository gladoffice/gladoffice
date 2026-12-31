// SPDX-License-Identifier: Apache-2.0
/**
 * Artboards (docs/spec/svg-editor.md, Artboards): rectangles that mark a part of the drawing
 * to export as a file of its own. An ordinary layer in every other way, so it moves, resizes,
 * is named, deleted and undone as one. DOM-free.
 */
import { getNodeWorldBBox, type BBox } from './geometry'
import { ARTBOARD_ATTR, type NodeId, type Project, type SceneNode } from './types'

interface Artboard extends BBox {
  id: NodeId
  name: string
}

export const isArtboard = (node: SceneNode | undefined): boolean =>
  node?.type === 'rect' && node.attrs?.[ARTBOARD_ATTR] !== undefined

/** The artboards that are not hidden, in the order of the layers. */
export function artboardsOf(project: Project): Artboard[] {
  const found: Artboard[] = []
  const visit = (id: NodeId) => {
    const node = project.nodes[id]
    if (!node?.visible) return
    if (isArtboard(node)) found.push({ id, name: node.name, ...getNodeWorldBBox(project, id) })
    if (node.type === 'group') node.children.forEach(visit)
  }
  project.rootIds.forEach(visit)
  return found
}
