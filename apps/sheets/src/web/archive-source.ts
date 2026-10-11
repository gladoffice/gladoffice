// SPDX-License-Identifier: Apache-2.0
import type { EntrySource, MutationPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-core'
import { normalizeOoxmlPartPrefix } from '@gladoffice/xlsx-gateway/gateway/xlsx-namespace'
import type { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'

/** The worker client's archive operations; tests pass the in-process engine. */
type ArchiveClient = Pick<
  XlsxWorkerClient,
  'archiveManifest' | 'readEntries' | 'scanEntries' | 'saveArchive'
>

/** Only selected XML parts cross the worker boundary. Untouched compressed ZIP
 * members never round-trip through JavaScript or get recompressed on save. */
export async function browserEntrySource(
  client: ArchiveClient,
  bytes: Uint8Array,
): Promise<EntrySource> {
  const manifest = await client.archiveManifest(bytes)
  const byName = new Map(manifest.map((entry) => [entry.name, entry]))
  const cache = new Map<string, string>()
  return {
    paths: async () => [...byName.keys()],
    has: async (name) => byName.has(name),
    canPatch: async (name) => (byName.get(name)?.uncompressedSize ?? 0) <= 128 * 1024 * 1024,
    containsText: async (name, needle) =>
      (await client.scanEntries(bytes, [name], needle)).includes(name),
    releaseText: (name) => {
      cache.delete(name)
    },
    readText: async (name) => {
      const cached = cache.get(name)
      if (cached !== undefined) return cached
      if (!byName.has(name)) throw new Error(`Workbook part ${name} is missing.`)
      if ((byName.get(name)?.uncompressedSize ?? 0) > 128 * 1024 * 1024)
        throw new Error(`${name} is too large to edit safely in this browser.`)
      const entry = (await client.readEntries(bytes, [name]))[0]
      if (!entry) throw new Error(`Workbook part ${name} could not be read.`)
      const content = normalizeOoxmlPartPrefix(new TextDecoder().decode(entry.bytes))
      cache.set(name, content)
      return content
    },
  }
}
export async function applyBrowserPlan(
  client: ArchiveClient,
  bytes: Uint8Array,
  plan: MutationPlan,
): Promise<Uint8Array> {
  const encoder = new TextEncoder()
  return client.saveArchive(bytes, {
    replacements: [...plan.replaced].map(([name, value]) => ({
      name,
      bytes: encoder.encode(value),
    })),
    additions: [...plan.added]
      .map(([name, value]) => ({ name, bytes: encoder.encode(value) }))
      .concat(
        [...plan.addedBinary].map(([name, value]) => ({ name, bytes: new Uint8Array(value) })),
      ),
    removals: [...plan.removedEntries],
  })
}
