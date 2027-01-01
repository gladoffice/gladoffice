// SPDX-License-Identifier: Apache-2.0
/**
 * Long strings in a message to or from a worker (docs/spec/quality.md, Media in memory). A
 * structured clone writes a string again for every use of it, but an object once: a picture on
 * fifty slides arrived as fifty copies. So each long string travels as one `String` object.
 */

/** shorter ones cost less than the object would */
const LONG = 1024

type Json = Record<string, unknown>

/** an array or a plain object: the only things walked (bytes, maps and the like go as they are) */
const isTree = (value: unknown): value is Json => {
  if (!value || typeof value !== 'object') return false
  if (Array.isArray(value)) return true
  const proto = Object.getPrototypeOf(value)
  return proto === null || Object.getPrototypeOf(proto) === null
}

/** `value` to post: a copy of its arrays and plain objects, each long string as one object.
 * What was one object in it still is. */
export function packStrings<T>(value: T): T {
  const strings = new Map<string, unknown>()
  const copies = new Map<object, unknown>()
  const pack = (item: unknown): unknown => {
    if (typeof item === 'string') {
      if (item.length < LONG) return item
      if (!strings.has(item)) strings.set(item, Object(item))
      return strings.get(item)
    }
    if (!isTree(item)) return item
    let copy = copies.get(item)
    if (!copy) {
      copy = Array.isArray(item)
        ? item.map(pack)
        : Object.fromEntries(Object.entries(item).map(([key, one]) => [key, pack(one)]))
      copies.set(item, copy)
    }
    return copy
  }
  return pack(value) as T
}

/** The received `value` with its long strings as they were, in place; each is one string however
 * many places have it. */
export function unpackStrings<T>(value: T): T {
  const seen = new Set<object>()
  const unpack = (item: unknown): unknown => {
    if (Object.prototype.toString.call(item) === '[object String]') return String(item)
    if (!isTree(item) || seen.has(item)) return item
    seen.add(item)
    for (const key of Object.keys(item)) {
      const was = item[key]
      if (was && typeof was === 'object') item[key] = unpack(was)
    }
    return item
  }
  return unpack(value) as T
}
