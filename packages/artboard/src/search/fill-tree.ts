// SPDX-License-Identifier: Apache-2.0
/**
 * Fills MiniSearch's radix tree (`SearchableMap`) as its `set` does, edit for edit, so the
 * tree has the same nodes with their children in the same order (design.md, Templates ›
 * search index › First search in All). `set` finds a node's child by comparing the word's
 * next character with each child's edge in turn; the catalogue's top nodes have hundreds of
 * children, so a node with many keeps its edges by first character here while the tree
 * fills. A node's edges never share a first character, so the edge found is the one `set`
 * finds.
 */

/** a radix tree node: edge → child node, `''` → the word's value */
type Node = Map<string, unknown>

/** children from which a node keeps its edges by first character */
const WIDE = 8

/** sets words into `root` as `SearchableMap.set` would */
export function treeFiller(root: Node) {
  const wide = new Map<Node, Map<number, string>>()
  const edgeOf = (node: Node, char: number): string | undefined => {
    const index = wide.get(node)
    if (index) return index.get(char)
    if (node.size < WIDE) {
      for (const edge of node.keys()) if (edge !== '' && edge.charCodeAt(0) === char) return edge
      return undefined
    }
    const made = new Map<number, string>()
    for (const edge of node.keys()) if (edge !== '') made.set(edge.charCodeAt(0), edge)
    wide.set(node, made)
    return made.get(char)
  }
  return (word: string, value: unknown) => {
    let node = root
    let pos = 0
    while (pos < word.length) {
      const char = word.charCodeAt(pos)
      const edge = edgeOf(node, char)
      if (edge === undefined) {
        const rest = word.slice(pos)
        const child: Node = new Map()
        node.set(rest, child)
        wide.get(node)?.set(char, rest)
        node = child
        break
      }
      const len = Math.min(word.length - pos, edge.length)
      let offset = 1
      while (offset < len && word.charCodeAt(pos + offset) === edge.charCodeAt(offset)) ++offset
      const child = node.get(edge) as Node
      if (offset === edge.length) node = child
      else {
        // as `set`: the shared part becomes a new edge, after the node's other edges
        const intermediate: Node = new Map([[edge.slice(offset), child]])
        const shared = word.slice(pos, pos + offset)
        node.set(shared, intermediate)
        node.delete(edge)
        wide.get(node)?.set(char, shared)
        node = intermediate
      }
      pos += offset
    }
    node.set('', value)
  }
}
