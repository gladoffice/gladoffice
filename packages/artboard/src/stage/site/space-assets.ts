// SPDX-License-Identifier: Apache-2.0
/**
 * The body maps a space's export needs (docs/spec/slides-stage.md, 9.7): the maps of the
 * built-in bodies the stage uses, copied from our origin into the export (`assets/space-*`,
 * or data URLs in a single file), and their addresses for the runtime (`StageData.assets`).
 * Loaded only on export.
 */
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import type { Stage } from '../../types-stage'
import { BODY_MAPS, MAPS_OF } from '../space/bodies/maps'

/** the maps `stage` draws with, written into `out` (or inlined); undefined without any */
export async function spaceAssets(
  stage: Stage,
  single: boolean,
  out: Map<string, string | Uint8Array>,
): Promise<Record<string, string> | undefined> {
  if (stage.kind !== 'space') return undefined
  const names = new Set(
    (stage.objects ?? []).flatMap((o) => (o.body ? (MAPS_OF[o.body] ?? []) : [])),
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
