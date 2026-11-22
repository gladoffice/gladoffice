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

/**
 * The values to change in `current`: `edits` ({ path, value }, value undefined to delete a key)
 * where the regeneration changed a value the repository left as generated, or where both
 * changed it (then `conflicts` names the path and the value the repository had); `merged`
 * is `current` with the edits.
 */
export function regenMerge(base, next, current) {
  const edits = []
  const conflicts = []
  const walk = (b, n, c, path) => {
    if (isDeepStrictEqual(b, n) || isDeepStrictEqual(n, c)) return
    if (isDeepStrictEqual(b, c)) return void edits.push({ path, value: n })
    if (isObject(b) && isObject(n) && isObject(c)) {
      const keys = [...Object.keys(c), ...Object.keys(n).filter((k) => !(k in c))]
      for (const k of keys) walk(b[k], n[k], c[k], [...path, k])
      return
    }
    if (
      Array.isArray(b) &&
      Array.isArray(n) &&
      Array.isArray(c) &&
      b.length === n.length &&
      n.length === c.length
    ) {
      for (let i = 0; i < n.length; i++) walk(b[i], n[i], c[i], [...path, i])
      return
    }
    conflicts.push({ path, current: c })
    edits.push({ path, value: n })
  }
  walk(base, next, current, [])
  const merged = structuredClone(current)
  for (const { path, value } of edits) {
    if (!path.length) return { merged: structuredClone(next), edits, conflicts }
    const parent = path.slice(0, -1).reduce((o, k) => o[k], merged)
    if (value === undefined) delete parent[path.at(-1)]
    else parent[path.at(-1)] = structuredClone(value)
  }
  return { merged, edits, conflicts }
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
