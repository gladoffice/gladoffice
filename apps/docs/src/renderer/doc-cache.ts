// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as PmNode } from '@tiptap/pm/model'

/** Memoize an O(doc) derivation by PM doc reference (docs are immutable, so same ref ⇒ same content). */
export function cachedByDoc<T, D extends object = PmNode>(compute: (doc: D) => T): (doc: D) => T {
  const cache = new WeakMap<D, { value: T }>()
  return (doc) => {
    const hit = cache.get(doc)
    if (hit) return hit.value
    const value = compute(doc)
    cache.set(doc, { value })
    return value
  }
}
