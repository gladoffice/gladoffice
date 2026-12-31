// SPDX-License-Identifier: Apache-2.0
/**
 * A part of a drawing as a drawing of its own (docs/spec/svg-editor.md, Export of a part and
 * Artboards): the chosen layers cropped to what they draw, or what an artboard shows. Every
 * still exporter then writes it as it writes any drawing. DOM-free; loaded on use.
 */
import { displayProjectAt } from '../engine/apply'
import {
  getNodeWorldBBox,
  matrixForTransform,
  multiplyMatrices,
  unionBBoxes,
  type BBox,
  type Matrix,
} from '../model/geometry'
import { isArtboard } from '../model/artboards'
import { NO_BACKGROUND } from '../model/background'
import { clipShapeOf, maskLayerOf } from '../model/clip'
import { createGroup } from '../model/factories'
import type { NodeId, Project, SceneNode } from '../model/types'
import { drawnBox, hasFilter, intersection, type TextShapes } from './drawn-bounds'
import { filenameStem } from './dialog-export'
import { idsIn, renameMarkupIds, renameNodeIds } from './render-ids'

export { artboardsOf } from '../model/artboards'

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

/** A file name stem for each artboard: its name, numbered where two are the same. */
export function artboardStems(boards: readonly { name: string }[]): string[] {
  const used = new Set<string>()
  return boards.map(({ name }) => {
    // Windows takes no dot or space at the end, and a dot at the start hides a file
    const stem = filenameStem(name.replace(/^[.\s]+|[.\s]+$/g, ''), 'artboard')
    let free = stem
    for (let n = 2; used.has(free.toLowerCase()); n++) free = `${stem}-${n}`
    used.add(free.toLowerCase())
    return free
  })
}

/** The drawing as it stands at one moment, without its timeline and bones. */
export function stillAt(project: Project, timeMs: number, setupPose = false): Project {
  const {
    bones: _bones,
    boneOrder: _order,
    ik: _ik,
    ...still
  } = displayProjectAt(project, timeMs, undefined, { setupPose })
  return { ...still, tracks: [] }
}

/** Only the layers `keep` says, with the groups round them and what cuts those groups. */
function pruned(project: Project, keep: (node: SceneNode, parent: Matrix) => boolean | 'inside') {
  const nodes: Record<NodeId, SceneNode> = Object.create(null)
  const visit = (id: NodeId, parent: Matrix, whole: boolean): boolean => {
    const node = project.nodes[id]
    if (!node?.visible || nodes[id]) return false
    // an artboard marks a part and is not in the picture, unless a paint shows it
    if (isArtboard(node) && !drawnBox(project, id, parent)) return false
    const kept = whole || keep(node, parent)
    if (!kept) return false
    if (node.type !== 'group') {
      if (kept !== 'inside') nodes[id] = node
      return kept !== 'inside'
    }
    const matrix = multiplyMatrices(parent, matrixForTransform(node.transform))
    const cut = (clipShapeOf(project, node) ?? maskLayerOf(project, node))?.id
    // a chosen clipping shape or mask draws nothing alone: its whole group comes
    const all = kept === true || (cut !== undefined && keep(project.nodes[cut]!, matrix) === true)
    const children = node.children.filter((child) => child !== cut && visit(child, matrix, all))
    if (!children.length) return false
    if (cut !== undefined && visit(cut, matrix, true)) children.push(cut)
    nodes[id] = { ...node, children }
    return true
  }
  return { rootIds: project.rootIds.filter((id) => visit(id, IDENTITY, false)), nodes }
}

/** Kept definitions as their top-level elements; the import leaves no comment or CDATA in them. */
function definitions(markup: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (const tag of markup.matchAll(/<(\/?)[a-z](?:"[^"]*"|'[^']*'|[^<>"'])*>/gi)) {
    if (tag[1]) depth -= 1
    else {
      if (depth === 0) start = tag.index
      if (!tag[0].endsWith('/>')) depth += 1
    }
    if (depth === 0) parts.push(markup.slice(start, tag.index + tag[0].length))
  }
  return parts
}

/**
 * What the kept layers refer to: the kept definitions (gradients, clips, symbols) and, for a
 * clone of a layer that is not in the part, that layer in a group that is not shown.
 */
function withReferences(project: Project, part: ReturnType<typeof pruned>) {
  const { rootAttributes = {}, head = [], defs = '' } = project.preserved ?? {}
  const styles = head.filter((markup) => /^<(?:\w+:)?style[\s>]/i.test(markup))
  const sources = definitions(defs).map((markup) => ({
    ...idsIn((rename) => renameMarkupIds(markup, rename)),
    markup,
    style: /<style[\s>]/i.test(markup),
  }))
  const layers = Object.values(project.nodes).map((node) => ({
    ...idsIn((rename) => renameNodeIds(node, rename)),
    id: node.id,
  }))
  const nodes = { ...part.nodes }
  const needed = new Set<string>()
  const kept = new Set<(typeof sources)[number]>()
  const hidden: NodeId[] = []
  const need = (used: Set<string>): void => {
    for (const id of used) {
      if (needed.has(id)) continue
      needed.add(id)
      for (const source of sources) if (source.own.has(id)) take(source)
      const layer = layers.find((one) => one.own.has(id))
      if (!layer || nodes[layer.id]) continue
      hidden.push(layer.id)
      add(layer.id)
    }
  }
  const add = (id: NodeId): void => {
    const node = project.nodes[id]
    if (!node || nodes[id]) return
    nodes[id] = node
    need(layers.find((one) => one.id === id)!.used)
    if (node.type === 'group') node.children.forEach(add)
  }
  const take = (source: (typeof sources)[number]): void => {
    if (kept.has(source)) return
    kept.add(source)
    need(source.used)
  }
  sources.filter(({ style }) => style).forEach(take)
  need(idsIn((rename) => [...styles, ''].forEach((css) => renameMarkupIds(css, rename))).used)
  for (const { id, used } of layers) if (part.nodes[id]) need(used)
  const rootIds = [...part.rootIds]
  if (hidden.length) {
    const group = createGroup({ name: 'Group', visible: false, children: hidden })
    nodes[group.id] = group
    rootIds.push(group.id)
  }
  // the root's size and place are the whole drawing's
  const {
    viewBox: _v,
    width: _w,
    height: _h,
    preserveAspectRatio: _p,
    ...attributes
  } = rootAttributes
  const preserved = {
    rootAttributes: attributes,
    head: styles,
    defs: sources.flatMap((source) => (kept.has(source) ? source.markup : [])).join(''),
  }
  return { nodes, rootIds, ...(project.preserved ? { preserved } : {}) }
}

function cropped(
  project: Project,
  name: string,
  { x, y, width, height }: BBox,
  part: ReturnType<typeof pruned>,
): Project {
  const { nodes, rootIds, preserved } = withReferences(project, part)
  for (const id of part.rootIds) {
    const { transform, ...node } = nodes[id]!
    nodes[id] = {
      ...node,
      transform: { ...transform, x: transform.x - x, y: transform.y - y },
    } as SceneNode
  }
  const { preserved: _whole, info, ...rest } = project
  // the title and the description are the whole drawing's; whose work it is stays said
  const { title: _t, description: _d, keywords: _k, ...rights } = info ?? {}
  return {
    ...rest,
    name,
    width,
    height,
    nodes,
    rootIds,
    ...(preserved ? { preserved } : {}),
    ...(Object.keys(rights).length ? { info: rights } : {}),
    whole: { width: project.width, height: project.height },
  }
}

/** Whole pixels round a box, so a picture at its own size is not blurred. */
export function wholePixels(box: BBox): BBox {
  const [x, y] = [Math.floor(box.x + 1e-3), Math.floor(box.y + 1e-3)]
  return {
    x,
    y,
    width: Math.max(1, Math.ceil(box.x + box.width - 1e-3) - x),
    height: Math.max(1, Math.ceil(box.y + box.height - 1e-3) - y),
  }
}

/**
 * The layers `ids` of a still drawing (`stillAt`) as a drawing of their own, without the
 * artboard's background; one artboard alone gives what it shows, background and all. Null
 * where the layers draw nothing.
 */
export function partOf(
  project: Project,
  ids: readonly NodeId[],
  texts?: TextShapes,
): Project | null {
  const [only] = ids
  const name = ids.length === 1 ? (project.nodes[only!]?.name ?? project.name) : project.name
  if (ids.length === 1 && isArtboard(project.nodes[only!])) {
    const box = getNodeWorldBBox(project, only!)
    if (!(box.width > 0 && box.height > 0)) return null
    const part = pruned(project, (node, parent) => {
      const drawn = drawnBox(project, node.id, parent, texts)
      if (!drawn || !intersection(drawn, box)) return false
      return node.type !== 'group' || hasFilter(node) ? true : 'inside'
    })
    return cropped(project, name, box, part)
  }
  const chosen = new Set(ids)
  const part = pruned(project, (node) => chosen.has(node.id) || (node.type === 'group' && 'inside'))
  const boxes = part.rootIds.map((id) =>
    drawnBox({ ...project, nodes: part.nodes }, id, IDENTITY, texts),
  )
  const box = unionBBoxes(boxes.filter((one) => one !== null))
  if (!box) return null
  return { ...cropped(project, name, wholePixels(box), part), background: NO_BACKGROUND }
}
