// SPDX-License-Identifier: MIT
/**
 * A regenerated template carried onto the repository's copy (docs/spec/svg-asset-library.md,
 * 14. Videos after a redraw): a three-way merge of the generator's output on the packs the
 * template recorded (base), its output with the redrawn assets (next) and the template as the
 * repository holds it now (current), which may have been edited after the generation.
 */
import { isDeepStrictEqual } from 'node:util'
import { deleteAt, setAt } from './lib/json-text-edit.mjs'

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** the items' ids when every item is an object with a distinct string id, else null */
const idsOf = (a) => {
  if (!Array.isArray(a) || !a.length) return null
  const ids = a.map((v) => (isObject(v) && typeof v.id === 'string' ? v.id : null))
  return ids.includes(null) || new Set(ids).size !== ids.length ? null : ids
}

/** `items` (ids) in the order of `order`, the others after the item they follow in `items` */
const orderLike = (items, order) => {
  const rank = new Map(order.map((id, i) => [id, i]))
  const placed = items.filter((id) => rank.has(id)).sort((a, b) => rank.get(a) - rank.get(b))
  for (let i = 0; i < items.length; i++) {
    if (rank.has(items[i])) continue
    const prev = items
      .slice(0, i)
      .reverse()
      .find((id) => placed.includes(id))
    placed.splice(prev === undefined ? 0 : placed.indexOf(prev) + 1, 0, items[i])
  }
  return placed
}

/**
 * The values to change in `current`: `edits` ({ path, value }, value undefined to delete a key)
 * where the regeneration changed a value the repository left as generated, or where both
 * changed it (then `conflicts` names the path and the value the repository had); `merged`
 * is `current` with the edits.
 */
export function regenMerge(base, next, current) {
  const edits = []
  const conflicts = []
  // the merged value of one place; edits go to `out` (a scratch list inside a rebuilt array)
  const walk = (b, n, c, path, out) => {
    if (isDeepStrictEqual(b, n) || isDeepStrictEqual(n, c)) return c
    if (isDeepStrictEqual(b, c)) return (void out.push({ path, value: n }), n)
    if (isObject(b) && isObject(n) && isObject(c)) {
      const keys = [...Object.keys(c), ...Object.keys(n).filter((k) => !(k in c))]
      const o = {}
      for (const k of keys) {
        const v = walk(b[k], n[k], c[k], [...path, k], out)
        if (v !== undefined) o[k] = v
      }
      return o
    }
    const [bi, ni, ci] = [idsOf(b), idsOf(n), idsOf(c)]
    const byId = bi && ni && ci
    if (byId && isDeepStrictEqual([...bi].sort(), [...ni].sort()))
      return walkById(b, n, c, path, out, bi, ni, ci)
    if (
      !byId &&
      Array.isArray(b) &&
      Array.isArray(n) &&
      Array.isArray(c) &&
      b.length === n.length &&
      n.length === c.length
    )
      return n.map((_, i) => walk(b[i], n[i], c[i], [...path, i], out))
    conflicts.push({ path, current: c })
    out.push({ path, value: n })
    return n
  }
  // arrays of objects with ids whose base and next hold the same ids: matched by id, the
  // repository's added and removed items kept
  const walkById = (b, n, c, path, out, bi, ni, ci) => {
    const [B, N, C] = [b, n, c].map((a) => new Map(a.map((v) => [v.id, v])))
    const kept = (ids) => ids.filter((id) => C.has(id) || !B.has(id))
    let order = ci
    if (!isDeepStrictEqual(ni, bi)) {
      if (
        !isDeepStrictEqual(
          kept(bi),
          ci.filter((id) => B.has(id)),
        )
      )
        conflicts.push({ path, current: c })
      // next's order; an item only the repository has after the item it follows there
      order = kept(ni)
      ci.forEach((id, i) => {
        if (B.has(id)) return
        const prev = ci
          .slice(0, i)
          .reverse()
          .find((p) => order.includes(p))
        order.splice(prev === undefined ? 0 : order.indexOf(prev) + 1, 0, id)
      })
    }
    const same = isDeepStrictEqual(order, ci)
    const scratch = []
    const items = order.map((id, i) =>
      B.has(id)
        ? walk(B.get(id), N.get(id), C.get(id), [...path, i], same ? out : scratch)
        : C.get(id),
    )
    if (!same) out.push({ path, value: items })
    return items
  }
  const merged = walk(base, next, current, [], edits)
  return { merged: structuredClone(merged), edits, conflicts }
}

/** The template text with the edits made in place, every other byte kept. */
export function writeMerge(text, edits) {
  let out = text
  for (const { path, value } of edits)
    out = !path.length
      ? `${JSON.stringify(value, null, 2)}\n`
      : value === undefined
        ? deleteAt(out, path)
        : setAt(out, path, value)
  return out
}
