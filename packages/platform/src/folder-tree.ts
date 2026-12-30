// SPDX-License-Identifier: Apache-2.0
/** A destination entry as the save's own listing found it, `name` as the folder spells it. */
export interface Found {
  name: string
  kind: 'file' | 'directory' | 'other'
  size?: number
  /** a folder's entries by their case-folded name */
  children?: Map<string, Found>
  /** a folder's dot-entries and system files: counted and kept, never entered */
  dots?: number
  /** a file this save writes, or a folder it makes */
  planned?: boolean
}

/** The files of a surveyed folder by their `/` path, as the listing found them. */
export function filesOf(
  node: Found,
  prefix = '',
  out = new Map<string, Found>(),
): Map<string, Found> {
  for (const child of node.children!.values()) {
    const path = prefix + child.name
    if (child.kind === 'directory') filesOf(child, `${path}/`, out)
    else if (child.kind === 'file') out.set(path, child)
  }
  return out
}
