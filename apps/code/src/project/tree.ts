// SPDX-License-Identifier: Apache-2.0
// The project panel's state without UI (docs/spec/editors/code-text.md, Project folder): a
// lazily listed tree; the open files are in files.svelte.ts.
import type { PackageDirectory } from '@gladoffice/platform/package-folder'
import { listProject, parentOf, type ProjectEntry, type ProjectListing } from './project'

export interface TreeRow {
  entry: ProjectEntry
  depth: number
  expanded: boolean
}

interface ProjectTree {
  /** listed folders by path (`''` is the project folder) */
  listings: Map<string, ProjectListing>
  expanded: Set<string>
}

export const emptyTree = (): ProjectTree => ({ listings: new Map(), expanded: new Set(['']) })

/** List a folder and mark it expanded. */
export async function expand(root: PackageDirectory, tree: ProjectTree, folder: string) {
  tree.listings.set(folder, await listProject(root, folder))
  tree.expanded.add(folder)
}

export function collapse(tree: ProjectTree, folder: string) {
  tree.expanded.delete(folder)
}

/** List every expanded folder again; one that is gone stops being expanded. */
export async function refresh(root: PackageDirectory, tree: ProjectTree) {
  // a parent's path is shorter than its children's: listed before them
  const folders = [...tree.expanded].sort((a, b) => a.length - b.length)
  tree.listings.clear()
  for (const folder of folders) {
    if (folder && !tree.listings.get(parentOf(folder))?.entries.some((e) => e.path === folder)) {
      tree.expanded.delete(folder)
      continue
    }
    try {
      tree.listings.set(folder, await listProject(root, folder))
    } catch {
      tree.expanded.delete(folder)
    }
  }
}

/** The rows the panel shows: expanded folders' entries, depth first. */
export function rows(tree: ProjectTree, folder = '', depth = 0): TreeRow[] {
  const listing = tree.expanded.has(folder) ? tree.listings.get(folder) : undefined
  if (!listing) return []
  return listing.entries.flatMap((entry) => {
    const expanded = entry.kind === 'directory' && tree.expanded.has(entry.path)
    const row: TreeRow = { entry, depth, expanded }
    return expanded ? [row, ...rows(tree, entry.path, depth + 1)] : [row]
  })
}

export type TreeCommand = {
  do: 'select' | 'expand' | 'collapse' | 'activate' | 'rename' | 'delete'
  path: string
} | null

/** What a key does on the tree's selected row (the WAI-ARIA tree view pattern, plus F2 and
 * Delete as in file managers). */
export function treeKey(shown: TreeRow[], selected: string | null, key: string): TreeCommand {
  const at = shown.findIndex((row) => row.entry.path === selected)
  const row = shown[at]
  const select = (index: number) => {
    const target = shown[Math.max(0, Math.min(shown.length - 1, index))]
    return target ? ({ do: 'select', path: target.entry.path } as const) : null
  }
  if (!row) return key === 'ArrowDown' || key === 'Home' ? select(0) : null
  const path = row.entry.path
  const folder = row.entry.kind === 'directory'
  switch (key) {
    case 'ArrowDown':
      return select(at + 1)
    case 'ArrowUp':
      return select(at - 1)
    case 'Home':
      return select(0)
    case 'End':
      return select(shown.length - 1)
    case 'ArrowRight':
      if (!folder) return null
      return row.expanded ? select(at + 1) : { do: 'expand', path }
    case 'ArrowLeft': {
      if (folder && row.expanded) return { do: 'collapse', path }
      const parent = parentOf(path)
      return parent ? { do: 'select', path: parent } : null
    }
    case 'Enter':
      return { do: 'activate', path }
    case 'F2':
      return folder ? null : { do: 'rename', path }
    case 'Delete':
      return folder ? null : { do: 'delete', path }
    default:
      return null
  }
}
