// SPDX-License-Identifier: Apache-2.0
export interface SourceChunk {
  fileName: string
  facadeModuleId: string | null
  modules: Record<string, unknown>
  imports: string[]
  dynamicImports: string[]
  isDynamicEntry: boolean
}

function sourceMatches(id: string, suffix: string): boolean {
  return id.replaceAll('\\', '/').split('?')[0].endsWith(suffix)
}

/** Rollup can choose a shared facade while retaining the true source module. */
export function findSourceChunk<T extends SourceChunk>(
  chunks: T[],
  sourceSuffix: string,
): T | undefined {
  return (
    chunks.find(
      (chunk) => chunk.facadeModuleId && sourceMatches(chunk.facadeModuleId, sourceSuffix),
    ) ??
    chunks.find((chunk) => Object.keys(chunk.modules).some((id) => sourceMatches(id, sourceSuffix)))
  )
}

/** Check reachability from an actual dynamic entry, including shared chunks. */
export function hasLazyProvenance(chunks: SourceChunk[], fileName: string): boolean {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))
  const reached = new Set<string>()
  const visit = (name: string): void => {
    if (reached.has(name)) return
    reached.add(name)
    byName.get(name)?.imports.forEach(visit)
  }
  for (const chunk of chunks) {
    if (chunk.isDynamicEntry) visit(chunk.fileName)
    chunk.dynamicImports.forEach(visit)
  }
  return reached.has(fileName)
}
