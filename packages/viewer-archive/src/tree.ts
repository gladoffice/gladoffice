// SPDX-License-Identifier: Apache-2.0
/** The archive's entries as a tree of folders, and the rows a view of it shows. DOM-free. */
import type { Entry } from './archive'

export interface Node {
  name: string
  /** the folder or file path, `/`-separated */
  path: string
  dir: boolean
  /** a folder sums its files */
  size: number
  packed?: number
  modified?: Date
  entry?: Entry
  children: Node[]
}

export function buildTree(entries: Entry[]): Node {
  const root: Node = { name: '', path: '', dir: true, size: 0, children: [] }
  const folders = new Map<string, Node>([['', root]])
  const folder = (path: string): Node => {
    let node = folders.get(path)
    if (node) return node
    const cut = path.lastIndexOf('/')
    const parent = folder(cut < 0 ? '' : path.slice(0, cut))
    node = { name: path.slice(cut + 1), path, dir: true, size: 0, children: [] }
    parent.children.push(node)
    folders.set(path, node)
    return node
  }
  for (const entry of entries) {
    const path = entry.path.replace(/^\/+/, '')
    if (!path) continue
    if (entry.dir) {
      const node = folder(path)
      node.entry = entry
      node.modified = entry.modified
      continue
    }
    const cut = path.lastIndexOf('/')
    const parent = folder(cut < 0 ? '' : path.slice(0, cut))
    parent.children.push({
      name: path.slice(cut + 1),
      path,
      dir: false,
      size: entry.size,
      packed: entry.packed,
      modified: entry.modified,
      entry,
      children: [],
    })
  }
  const sum = (node: Node): number => {
    if (node.dir) node.size = node.children.reduce((n, child) => n + sum(child), 0)
    return node.size
  }
  sum(root)
  return root
}

export type SortKey = 'name' | 'size' | 'packed' | 'modified'

interface Row {
  node: Node
  depth: number
  /** the label: the name, or the whole path while filtering */
  label: string
}

function compare(key: SortKey, a: Node, b: Node, names: Intl.Collator): number {
  if (key === 'name') return names.compare(a.name, b.name)
  if (key === 'modified') return (a.modified?.getTime() ?? 0) - (b.modified?.getTime() ?? 0)
  return (a[key] ?? 0) - (b[key] ?? 0)
}

function sorted(nodes: Node[], key: SortKey, descending: boolean): Node[] {
  const lang = globalThis.document?.documentElement.lang || 'en'
  const names = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' })
  return [...nodes].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1
    const order = compare(key, a, b, names) || names.compare(a.name, b.name)
    return descending ? -order : order
  })
}

/**
 * The rows to show: folders first, sorted by `key`, the children of folded folders left
 * out; with a filter, the matching files with their whole paths, without folders.
 */
export function rows(
  root: Node,
  options: { folded: Set<string>; key: SortKey; descending: boolean; filter: string },
): Row[] {
  const out: Row[] = []
  const filter = options.filter.trim().toLocaleLowerCase()
  if (filter) {
    const matches: Node[] = []
    const walk = (node: Node) => {
      for (const child of node.children) {
        if (child.dir) walk(child)
        else if (child.path.toLocaleLowerCase().includes(filter)) matches.push(child)
      }
    }
    walk(root)
    for (const node of sorted(matches, options.key, options.descending))
      out.push({ node, depth: 0, label: node.path })
    return out
  }
  const walk = (node: Node, depth: number) => {
    for (const child of sorted(node.children, options.key, options.descending)) {
      out.push({ node: child, depth, label: child.name })
      if (child.dir && !options.folded.has(child.path)) walk(child, depth + 1)
    }
  }
  walk(root, 0)
  return out
}

/** the files under the chosen nodes (a folder brings all of its files), each once */
export function filesOf(nodes: Node[]): Entry[] {
  const out = new Set<Entry>()
  const walk = (node: Node) => {
    if (!node.dir && node.entry) out.add(node.entry)
    for (const child of node.children) walk(child)
  }
  nodes.forEach(walk)
  return [...out]
}
