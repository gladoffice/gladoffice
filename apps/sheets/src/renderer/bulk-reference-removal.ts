// SPDX-License-Identifier: Apache-2.0
import type { RTree } from '@univerjs/core'
import { IDependencyManagerService } from '@univerjs/engine-formula'
import type { UniverRuntime } from './univer-state'

type Removal = Parameters<RTree['bulkRemove']>[0][number]
type Reference = Pick<Removal, 'id'>
type PerSheet<T> = Map<string, Map<string, T>>

interface ReferenceIndex extends Pick<RTree, 'bulkRemove' | 'bulkInsert' | 'bulkSearch' | 'clear'> {
  _tree?: PerSheet<{ all(): Reference[]; clear(): { load(references: Reference[]): void } }>
  /** by row and column, the formulas that read this one cell */
  _oneCellCache?: PerSheet<Map<number, Map<number, Set<Removal['id']>>>>
}

/** From here one pass over the whole index costs less than a search per formula. */
export const SWEEP_FROM = 100

/**
 * An inserted row takes every formula out of Univer's index of references and puts it in again.
 * To take one out, Univer lists everything that overlaps its range: 10,000 lookups in one table
 * are 100 million entries. So removals wait until the index is next used, and many go in one pass.
 */
export function installBulkReferenceRemoval(runtime: UniverRuntime): { dispose(): void } {
  const service = runtime.univer.__getInjector().get(IDependencyManagerService)
  const index = (service as unknown as { _dependencyRTreeCache?: ReferenceIndex })
    ._dependencyRTreeCache
  if (!index?._tree || !index._oneCellCache) return { dispose() {} }
  const { _tree: ranges, _oneCellCache: cells } = index
  const { bulkRemove, bulkInsert, bulkSearch, clear } = index
  let waiting: Removal[] = []

  function removeWaiting() {
    if (!waiting.length) return
    const removals = waiting
    waiting = []
    if (removals.length < SWEEP_FROM) return bulkRemove.call(index, removals)
    const gone = new Set(removals.map(({ id }) => id))
    for (const sheets of ranges.values())
      for (const tree of sheets.values()) {
        const all = tree.all()
        const kept = all.filter(({ id }) => !gone.has(id))
        if (kept.length < all.length) tree.clear().load(kept)
      }
    // the sets stay: a search tree open during a calculation holds them
    for (const sheets of cells.values())
      for (const rows of sheets.values())
        for (const row of rows.values())
          for (const readers of row.values())
            for (const id of readers) if (gone.has(id)) readers.delete(id)
  }

  index.bulkRemove = (removals) => {
    for (const removal of removals) waiting.push(removal)
  }
  // a formula of a changed name comes back under the same id
  index.bulkInsert = (items) => {
    removeWaiting()
    bulkInsert.call(index, items)
  }
  index.bulkSearch = (...search) => {
    removeWaiting()
    return bulkSearch.apply(index, search)
  }
  index.clear = () => {
    waiting = []
    clear.call(index)
  }
  return {
    dispose() {
      removeWaiting()
      Object.assign(index, { bulkRemove, bulkInsert, bulkSearch, clear })
    },
  }
}
