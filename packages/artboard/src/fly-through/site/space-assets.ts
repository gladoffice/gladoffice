// SPDX-License-Identifier: Apache-2.0
/**
 * The body maps a space's export needs (docs/spec/fly-through.md, 9.7): the maps of the
 * built-in bodies the fly-through uses, copied from our origin into the export (`assets/space-*`,
 * or data URLs in a single file), and their addresses for the runtime (`FlyThroughData.assets`).
 * Loaded only on export.
 */
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import type { FlyThrough } from '../../types-fly-through'
import { BODY_MAPS, MAPS_OF } from '../space/bodies/maps'

/** the maps `fly-through` draws with, written into `out` (or inlined); undefined without any */
export async function spaceAssets(
  flyThrough: FlyThrough,
  single: boolean,
  out: Map<string, string | Uint8Array>,
): Promise<Record<string, string> | undefined> {
  if (flyThrough.kind !== 'space') return undefined
  const names = new Set(
    (flyThrough.objects ?? []).flatMap((o) => (o.body ? (MAPS_OF[o.body] ?? []) : [])),
  )
  const assets: Record<string, string> = {}
  for (const name of names) {
    const url = BODY_MAPS[name]
    if (!url) continue
    try {
      const response = await fetch(url)
      if (!response.ok) continue
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (single) assets[name] = bytesToDataUrl(bytes, 'image/webp')
      else {
        const file = `assets/space-${name}.webp`
        out.set(file, bytes)
        assets[name] = file
      }
    } catch {
      // not reachable: the body draws without its map (the CLI's page inlines the maps)
    }
  }
  return Object.keys(assets).length ? assets : undefined
}
