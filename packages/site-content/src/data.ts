// SPDX-License-Identifier: Apache-2.0
// Plain values of a data file.
export type Data = Record<string, unknown>

export const isData = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((each, i) => same(each, b[i]))
  if (!isData(a) || !isData(b)) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]))
  )
}

/** what was changed from `was` to `now`, changed in `made` too, at every depth */
export function replayed(now: Data, was: Data, made: Data): Data {
  const all = { ...made }
  for (const name of new Set([...Object.keys(was), ...Object.keys(now)])) {
    const [value, before, own] = [now[name], was[name], made[name]]
    if (same(value, before)) continue
    all[name] =
      isData(value) && isData(before) && isData(own) ? replayed(value, before, own) : value
  }
  return all
}

/** the value at `author.name` */
export const valueAt = (value: unknown, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (at, key) => (isData(at) && Object.hasOwn(at, key) ? at[key] : undefined),
      value,
    )
