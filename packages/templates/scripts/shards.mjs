// SPDX-License-Identifier: MIT
/**
 * The one resolver of a template's file on the template site (docs/spec/architecture.md,
 * Templates, Template shards): the templates are packed into a fixed set of shards, so a
 * new template adds no file. Plain JavaScript without Node APIs: the build that writes
 * the shards, `loadTemplate`, check-web-build and the E2E specs all name files through it.
 */

/** The 32-bit FNV-1a hash of an id, which picks its template and translation shards. */
export function idHash(id) {
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

/** How many shards the templates are packed into: three hex digits. */
export const TEMPLATE_SHARDS = 4096

/** The folder of the template shards below the template files. */
export const TEMPLATE_FOLDER = 'template/'

/** The shard of a template id: three hex digits of its hash. */
export function templateShardOf(id) {
  return (idHash(id) % TEMPLATE_SHARDS).toString(16).padStart(3, '0')
}

/** Every shard's name, in order. */
export function templateShards() {
  return Array.from({ length: TEMPLATE_SHARDS }, (_, n) => n.toString(16).padStart(3, '0'))
}

/** A template's file below the template files: `template/<xxx>.json`. */
export function templateShardFile(id) {
  return `${TEMPLATE_FOLDER}${templateShardOf(id)}.json`
}
