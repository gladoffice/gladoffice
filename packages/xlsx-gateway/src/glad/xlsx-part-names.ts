// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// One part-name lookup for every caller of the save planner (worksheet and chart lookups,
// the parts a deleted sheet takes with it and those another part keeps): part names ignore
// letter case (Open Packaging Conventions), so a name finds its stored entry spelled exactly,
// else the first spelled otherwise; a relationship target finds it with its percent escapes
// decoded, else as written (`Q1%20Sales.xml` stored literally).
import { readOverrides, withoutSpans } from '@gladoffice/ooxml-repair/opc'
import { resolveRelTarget } from '../gateway/xlsx-drawing-add'

export class PartNames {
  private readonly exact: ReadonlySet<string>
  private readonly folded = new Map<string, string>()

  constructor(paths: readonly string[]) {
    this.exact = new Set(paths)
    for (const path of paths) {
      const key = path.toLowerCase()
      if (!this.folded.has(key)) this.folded.set(key, path)
    }
  }

  /// The stored entry `name` finds, an exact spelling first.
  find(name: string): string | undefined {
    return this.exact.has(name) ? name : this.folded.get(name.toLowerCase())
  }

  /// The stored entry a relationship target from part `owner` names; undefined for an
  /// unusable target or one that names no entry.
  target(owner: string, target: string): string | undefined {
    return this.first([resolved(owner, target), resolved(owner, target.replace(/%/g, '%25'))])
  }

  /// The stored entry a content-type override's part name (no leading slash) names: its
  /// escapes decoded, else as written.
  override(partName: string): string | undefined {
    let decoded: string | undefined
    try {
      decoded = decodeURIComponent(partName)
    } catch {
      decoded = undefined
    }
    return this.first([decoded, partName])
  }

  /// The first of `names` stored exactly, else the first stored in other capitals.
  private first(names: readonly (string | undefined)[]): string | undefined {
    const found = names.find((name) => name !== undefined && this.exact.has(name))
    if (found !== undefined) return found
    for (const name of names) {
      const stored = name === undefined ? undefined : this.folded.get(name.toLowerCase())
      if (stored !== undefined) return stored
    }
    return undefined
  }
}

function resolved(owner: string, target: string): string | undefined {
  try {
    return resolveRelTarget(owner, target)
  } catch {
    return undefined
  }
}

/// Removes the [Content_Types].xml Overrides of the given part paths (worksheets,
/// drawings, charts, comments, tables) in one pass. Parts covered by a Default extension
/// mapping have no Override; nothing changes for them.
/// `partPaths` are stored entry names; `packagePaths` every entry of the package. Each
/// override's part name resolves to the entry it names by the one lookup (its escapes
/// decoded first, an exact spelling first), so `/xl/Report%241.xml` (`Report$1.xml`) and
/// `/xl/Report%25241.xml` (`Report%241.xml`) never stand for each other.
export function removePartOverrides(
  contentTypesXml: string,
  partPaths: Iterable<string>,
  packagePaths: readonly string[],
): string {
  const wanted = new Set(partPaths)
  if (wanted.size === 0) return contentTypesXml
  const names = new PartNames([...packagePaths, ...wanted])
  return withoutSpans(
    contentTypesXml,
    readOverrides(contentTypesXml).filter((override) => {
      const stored = names.override(override.partName)
      return stored !== undefined && wanted.has(stored)
    }),
  )
}
