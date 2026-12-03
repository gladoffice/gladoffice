// SPDX-License-Identifier: Apache-2.0

/**
 * A cache of values for one document version at a time (the project object, which every edit
 * replaces): a newer version drops the older one's values, so the undo history, which keeps
 * the old versions, never keeps what was worked out from them. Within the version at most
 * `limit` values, the oldest dropped first.
 */
interface VersionCache<K, V> {
  /** the value for `key` in `version`, made by `make` once */
  get(version: object, key: K, make: () => V): V
  /** `version` is the latest: an older one's values go, even if nothing is asked of it */
  advance(version: object): void
  /** forget everything (the overlays that used it are off) */
  clear(): void
}

export function versionCache<K, V>(limit: number): VersionCache<K, V> {
  let current: object | null = null
  let values = new Map<K, V>()
  const advance = (version: object) => {
    if (version === current) return
    current = version
    values = new Map()
  }
  return {
    advance,
    get(version, key, make) {
      advance(version)
      if (values.has(key)) return values.get(key)!
      const value = make()
      if (values.size >= limit) values.delete(values.keys().next().value!)
      values.set(key, value)
      return value
    },
    clear() {
      current = null
      values = new Map()
    },
  }
}
