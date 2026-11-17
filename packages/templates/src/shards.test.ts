// SPDX-License-Identifier: MIT
// docs/spec/architecture.md, Templates, Template shards: one resolver names a template's file.
import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { shardOf } from '../scripts/translations-core.mjs'
import { TEMPLATE_SHARDS, templateShardFile, templateShardOf } from '../scripts/shards.mjs'

describe('template shards', () => {
  it('a template id resolves to one of a fixed set of shards', () => {
    expect(TEMPLATE_SHARDS).toBe(4096)
    const ids = readdirSync(new URL('../templates/', import.meta.url))
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -5))
    const used = new Set<string>()
    for (const id of ids) {
      const shard = templateShardOf(id)
      expect(shard).toMatch(/^[0-9a-f]{3}$/)
      expect(templateShardFile(id)).toBe(`template/${shard}.json`)
      used.add(shard)
    }
    // the same id always lands in the same shard, and the shards stay a fixed set
    expect(templateShardOf(ids[0]!)).toBe(templateShardOf(ids[0]!))
    expect(used.size).toBeLessThanOrEqual(TEMPLATE_SHARDS)
    // stable values: a change here moves every template to another file
    expect(templateShardOf('poster-x')).toBe('741')
  })

  it('the translation shards keep their hash', () => {
    // the same FNV-1a hash, two hex digits of 256
    expect(shardOf('poster-x')).toBe('41')
  })
})
